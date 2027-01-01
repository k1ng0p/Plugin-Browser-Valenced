import { Checkbox } from '@valenced/components'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { React, ReactNative } from '@valenced/react'
import { proxify } from '@valenced/utils/proxy'
import {
	cachedAvatar,
	catalog,
	discordUser,
	githubAvatar,
	newRepoCount,
	unreadCount,
	useStore,
} from './data'
import {
	AVATAR_SIZE,
	asset,
	h,
	ICON_INDENT,
	icon,
	iconSlot,
	inform,
	isRemote,
	NOTICE,
	SUPPORT_NOTICE,
} from './shared'
import { WarningNote } from './sheets/common'
import { PluginByline } from './sheets/contributors'
import type { CopyKind } from './duplicates'
import type { ListedPlugin, Listing, Note, PluginKind, Repo } from './shared'
export type CardUpdate = {
	from: string
	to: string
	state: 'ready' | 'busy' | 'pending'
	onPress: () => void
}

export function RepoAvatar({
	repo,
	listing,
	epoch,
	person,
	size = AVATAR_SIZE,
}: {
	repo: Repo
	listing?: Listing
	epoch: number
	person?: boolean
	size?: number
}) {
	const { Image, View } = ReactNative
	const [discordUrl, setDiscordUrl] = React.useState<string | null>(() =>
		repo.discord ? cachedAvatar(repo.discord) : null,
	)
	const [failed, setFailed] = React.useState(0)

	React.useEffect(() => {
		if (!repo.discord) return
		let cancelled = false
		discordUser(repo.discord).then(user => {
			if (!cancelled) setDiscordUrl(user.avatar)
		})
		return () => {
			cancelled = true
		}
	}, [repo.discord, epoch])

	React.useEffect(() => setFailed(0), [discordUrl, epoch])

	const candidates = [
		discordUrl,
		person ? undefined : listing?.icon,
		githubAvatar(repo.source, epoch),
		githubAvatar(repo.url, epoch),
	]
		.filter(isRemote)
		.filter((url, index, all) => all.indexOf(url) === index)

	const frame = (child: any) =>
		h(
			View,
			{
				style: {
					width: size,
					height: size,
					alignItems: 'center',
					justifyContent: 'center',
				},
			},
			child,
		)

	if (failed >= candidates.length)
		return frame(icon(isRemote(listing?.icon) ? undefined : listing?.icon))
	return frame(
		h(Image, {
			key: candidates[failed],
			source: { uri: candidates[failed] },
			style: {
				width: size,
				height: size,
				borderRadius: size / 2,
				backgroundColor: '#4E5058',
			},
			onError: () => setFailed((count: number) => count + 1),
		}),
	)
}

type PluginCardProps = {
	pinned?: boolean
	compact?: boolean
	plugin: ListedPlugin
	version?: string
	origin?: string
	actions: any[]
	copies?: { label: string; kind: CopyKind; onPress: () => void }
	update?: CardUpdate
	warning?: string
	selectable?: boolean
	selected?: boolean
	onPress?: () => void
	onLongPress?: () => void
}

export function PluginCard(props: PluginCardProps) {
	const {
		plugin,
		version,
		pinned,
		compact,
		origin,
		actions,
		copies,
		update,
		warning,
		selectable,
		selected,
		onPress,
		onLongPress,
	} = props
	const { Pressable, View } = ReactNative
	const { Button, Card, Text } = Design
	return h(
		Pressable,
		{ onPress, onLongPress, delayLongPress: 350 },
		h(
			Card,
			{ style: { paddingVertical: 12, paddingHorizontal: 12 } },
			h(
				View,
				{ style: { width: '100%' } },
				h(
					View,
					{
						style: {
							flexDirection: 'row',
							alignItems: 'center',
							width: '100%',
						},
					},
					h(
						View,
						{
							style: {
								flexDirection: 'row',
								alignItems: 'center',
								flex: 1,
								minWidth: 0,
							},
						},
						iconSlot(icon(plugin.icon, 'PuzzlePieceIcon')),
						h(
							Text,
							{
								variant: 'heading-lg/semibold',
								numberOfLines: 1,
								style: { flexShrink: 1 },
							},
							plugin.name,
						),
						version
							? h(
									Text,
									{
										variant: 'text-xs/medium',
										color: 'text-muted',
										style: { marginLeft: 8 },
									},
									version,
								)
							: null,
					),
					selectable
						? h(
								View,
								{ style: { marginLeft: 8 } },
								h(Checkbox, { checked: !!selected, onToggle: onPress }),
							)
						: h(
								View,
								{
									style: {
										flexDirection: 'row',
										alignItems: 'center',
										marginLeft: 8,
									},
								},
								...actions
									.filter(Boolean)
									.map((action, index) =>
										h(
											View,
											{ key: index, style: { marginLeft: index ? 8 : 0 } },
											action,
										),
									),
							),
				),
				h(
					View,
					{ style: { paddingLeft: ICON_INDENT, marginTop: 6 } },
					!compact && h(PluginByline, { plugin }),
					origin &&
						h(
							Text,
							{
								color: 'text-muted',
								variant: 'text-sm/medium',
								style: { marginTop: 2 },
							},
							origin,
						),
					h(
						Text,
						{
							variant: 'text-md/medium',
							numberOfLines: 3,
							style: { marginTop: compact ? 0 : 6 },
						},
						plugin.description,
					),
					copies &&
						h(
							Pressable,
							{
								onPress: copies.onPress,
								style: { alignSelf: 'flex-start', marginTop: 6 },
							},
							h(Badge, { label: copies.label, tone: COPY_TONES[copies.kind] }),
						),
					pinned &&
						h(
							Text,
							{
								variant: 'text-sm/semibold',
								color: 'text-link',
								style: { marginTop: 6 },
							},
							'Pinned \u2022 updates are skipped',
						),
					update &&
						h(
							View,
							{
								style: {
									flexDirection: 'row',
									alignItems: 'center',
									marginTop: 10,
									paddingVertical: 6,
									paddingLeft: 10,
									paddingRight: 6,
									borderRadius: 8,
									backgroundColor: 'rgba(88, 101, 242, 0.14)',
								},
							},
							h(
								Text,
								{
									variant: 'text-sm/semibold',
									color:
										update.state === 'pending' ? 'text-muted' : 'text-link',
									style: { flex: 1 },
								},
								update.state === 'pending'
									? 'Updated, reload to apply it'
									: `Update available: ${update.from} to ${update.to}`,
							),
							update.state !== 'pending' &&
								h(Button, {
									text: 'Update',
									size: 'sm',
									icon: asset('DownloadIcon'),
									loading: update.state === 'busy',
									onPress: update.onPress,
								}),
						),
					warning ? h(WarningNote, { text: warning }) : null,
				),
			),
		),
	)
}

export function NoteBanner({ note }: { note: Note }) {
	const { Card, Text } = Design
	const color =
		note.level === 'critical'
			? 'text-feedback-critical'
			: note.level === 'warning'
				? 'text-feedback-warning'
				: undefined
	return h(
		Card,
		{ border: 'strong', style: { paddingVertical: 14, paddingHorizontal: 16 } },
		note.title
			? h(Text, { variant: 'heading-md/semibold', color }, note.title)
			: null,
		h(
			Text,
			{
				variant: 'text-sm/medium',
				color: color ?? 'text-muted',
				style: { marginTop: note.title ? 4 : 0 },
			},
			note.text,
		),
	)
}

export type Tile = {
	label: string
	value: number
	icon?: unknown
	onPress: () => void
}

const ICON_TINT = '#B5BAC1'

export function OverviewGrid({
	installed,
	repos,
	kinds,
	loading,
}: {
	installed: Tile
	repos: Tile
	kinds: Tile[]
	loading: number
}) {
	const { Image, Pressable, View } = ReactNative
	const { Card, Text } = Design
	const tile = (item: Tile, note?: string) =>
		h(
			Pressable,
			{ key: item.label, onPress: item.onPress, style: { flex: 1 } },
			h(
				Card,
				{
					border: 'strong',
					style: { paddingVertical: 12, paddingHorizontal: 12 },
				},
				h(
					View,
					{ style: { flexDirection: 'row', alignItems: 'center', gap: 12 } },
					h(
						View,
						{
							style: {
								width: 36,
								height: 36,
								borderRadius: 18,
								alignItems: 'center',
								justifyContent: 'center',
								backgroundColor: `${ICON_TINT}33`,
							},
						},
						item.icon
							? h(Image, {
									source: item.icon,
									style: { width: 20, height: 20, tintColor: ICON_TINT },
								})
							: null,
					),
					h(
						View,
						{ style: { flex: 1 } },
						h(Text, { variant: 'heading-lg/semibold' }, String(item.value)),
						h(
							Text,
							{
								variant: 'text-xs/medium',
								color: 'text-muted',
								numberOfLines: 1,
							},
							note ?? item.label,
						),
					),
				),
			),
		)
	const rows = [
		[installed, repos],
		...Array.from({ length: Math.ceil(kinds.length / 2) }, (_, index) =>
			kinds.slice(index * 2, index * 2 + 2),
		),
	]

	return h(
		View,
		{ style: { gap: 8 } },
		...rows.map((row, index) =>
			h(
				View,
				{ key: index, style: { flexDirection: 'row', gap: 8 } },
				...row.map(item =>
					tile(
						item,
						item === repos && loading
							? `Loading ${loading} more...`
							: undefined,
					),
				),
				row.length === 1 ? h(View, { key: 'gap', style: { flex: 1 } }) : null,
			),
		),
	)
}

export type Section = 'home' | 'browse' | 'installed' | 'updates' | 'settings'

const SECTIONS: { id: Section; label: string; icon: string[] }[] = [
	{
		id: 'home',
		label: 'Home',
		icon: ['HouseIcon', 'HomeIcon', 'ic_browse_channel'],
	},
	{
		id: 'browse',
		label: 'Browse',
		icon: ['CompassIcon', 'MagnifyingGlassIcon', 'PuzzlePieceIcon'],
	},
	{ id: 'installed', label: 'Installed', icon: ['CircleCheckIcon'] },
	{ id: 'updates', label: 'Updates', icon: ['DownloadIcon'] },
	{ id: 'settings', label: 'Settings', icon: ['SettingsIcon'] },
]

export type TabBadge = { count: number | '!'; tone: 'alert' | 'info' | 'warn' }
const BADGE_COLORS = { alert: '#F23F42', info: '#5865F2', warn: '#F0B232' }

const useNavStyles = proxify(() =>
	Design.createStyles({
		pill: {
			backgroundColor: Tokens.default.colors.MOBILE_KEYBOARD_PANEL_BACKGROUND,
		},
	}),
)

export function FloatingNav({
	section,
	badges,
	onSelect,
}: {
	section: Section
	badges: Partial<Record<Section, TabBadge>>
	onSelect: (section: Section) => void
}) {
	const { Pressable, View } = ReactNative
	const { Card, Text } = Design
	const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()
	const styles = useNavStyles()

	return h(
		View,
		{
			pointerEvents: 'box-none',
			style: {
				position: 'absolute',
				left: 8,
				right: 8,
				bottom: bottom + 8,
				alignItems: 'center',
			},
		},
		h(
			Card,
			{
				border: 'strong',
				style: [styles.pill, { padding: 4, borderRadius: 16, elevation: 20 }],
			},
			h(
				View,
				{
					accessibilityRole: 'tablist',
					style: { flexDirection: 'row', gap: 2 },
				},
				...SECTIONS.map(item => {
					const selected = item.id === section
					const badge = badges[item.id]
					return h(
						Pressable,
						{
							key: item.id,
							onPress: () => !selected && onSelect(item.id),
							accessibilityRole: 'tab',
							accessibilityLabel: badge
								? `${item.label}, ${badge.count}`
								: item.label,
							accessibilityState: { selected },
							style: {
								flexShrink: 1,
								minWidth: 56,
								alignItems: 'center',
								paddingVertical: 6,
								paddingHorizontal: 6,
								borderRadius: 12,
								backgroundColor: selected ? '#7f7f893d' : 'transparent',
							},
						},
						icon(item.icon.find(asset) ?? 'ic_browse_channel'),
						h(
							Text,
							{
								variant: 'text-xs/semibold',
								color: 'text-strong',
								lineClamp: 1,
								maxFontSizeMultiplier: 1.3,
								style: { marginTop: 4 },
							},
							item.label,
						),
						badge && badge.count !== 0
							? h(
									View,
									{
										style: {
											position: 'absolute',
											top: 2,
											right: 6,
											minWidth: 16,
											height: 16,
											paddingHorizontal: 4,
											borderRadius: 8,
											alignItems: 'center',
											justifyContent: 'center',
											backgroundColor: BADGE_COLORS[badge.tone],
										},
									},
									h(
										Text,
										{
											variant: 'text-xs/bold',
											style: {
												color: badge.tone === 'warn' ? '#1E1F22' : '#FFFFFF',
												fontSize: 10,
											},
										},
										typeof badge.count === 'number' && badge.count > 99
											? '99+'
											: String(badge.count),
									),
								)
							: null,
					)
				}),
			),
		),
	)
}

export function TipNote({ text }: { text: string }) {
	const { Card, Text } = Design
	return h(
		Card,
		{ border: 'strong', style: { paddingVertical: 12, paddingHorizontal: 14 } },
		h(
			Text,
			{ variant: 'text-md/medium' },
			h(Text, { variant: 'text-md/semibold', color: 'text-link' }, 'Tip: '),
			text,
		),
	)
}

export function Notice() {
	const { View } = ReactNative
	const { Button, Card, Text } = Design
	return h(
		Card,
		{
			border: 'strong',
			style: { paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
		},
		h(
			View,
			{ style: { flexDirection: 'row', alignItems: 'center', gap: 8 } },
			h(ReactNative.Image, {
				source: asset('WarningIcon'),
				style: { width: 18, height: 18, tintColor: '#F0B232' },
			}),
			h(
				Text,
				{ variant: 'heading-md/semibold', style: { flex: 1 } },
				'Unofficial plugins',
			),
		),
		h(
			Text,
			{ variant: 'text-sm/medium', color: 'text-muted' },
			'Community plugins can run unverified code. Check the source and use them at your own risk.',
		),
		h(
			Text,
			{ variant: 'text-xs/medium', color: 'text-feedback-warning' },
			SUPPORT_NOTICE,
		),
		h(
			View,
			{ style: { flexDirection: 'row' } },
			h(Button, {
				text: 'Read more',
				size: 'sm',
				variant: 'secondary',
				onPress: () => inform('Unofficial sources', NOTICE),
			}),
		),
	)
}

type ProfileProps = {
	id: string
	avatar: any
	facts: string[]
	onGithub: () => void
	onProfile: () => void
	onCopyId: () => void
}

export function ProfileCard({
	id,
	avatar,
	facts,
	onGithub,
	onProfile,
	onCopyId,
}: ProfileProps) {
	const { Animated, Easing, Pressable, View } = ReactNative
	const { Button, Card, Text } = Design
	const turn = React.useRef(new Animated.Value(0)).current
	const [user, setUser] = React.useState<{
		name: string | null
		username: string | null
	}>()
	React.useEffect(() => {
		let alive = true
		discordUser(id).then(found => alive && setUser(found))
		return () => {
			alive = false
		}
	}, [id])
	const name = user?.name ?? user?.username ?? 'k1ng_op'
	React.useEffect(() => {
		const loop = Animated.loop(
			Animated.timing(turn, {
				toValue: 1,
				duration: 14000,
				easing: Easing.linear,
				useNativeDriver: true,
				isInteraction: false,
			}),
		)
		loop.start()
		return () => loop.stop()
	}, [turn])
	const rotate = turn.interpolate({
		inputRange: [0, 1],
		outputRange: ['0deg', '360deg'],
	})

	return h(
		Pressable,
		{
			onPress: onProfile,
			accessibilityRole: 'button',
			accessibilityLabel: `Open ${name}'s profile`,
		},
		h(
			Card,
			{ border: 'strong', style: { padding: 14, gap: 12 } },
			h(
				View,
				{ style: { flexDirection: 'row', alignItems: 'center', gap: 14 } },
				h(
					View,
					{
						style: {
							width: 84,
							height: 84,
							borderRadius: 42,
							borderWidth: 2,
							borderColor: '#5865F2',
							alignItems: 'center',
							justifyContent: 'center',
						},
					},
					h(Animated.View, { style: { transform: [{ rotate }] } }, avatar),
				),
				h(
					View,
					{ style: { flex: 1, gap: 2 } },
					h(Text, { variant: 'heading-lg/semibold', numberOfLines: 1 }, name),
					h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-muted',
							numberOfLines: 1,
						},
						user?.username && user.username !== name
							? `@${user.username} \u00b7 ID ${id}`
							: `ID ${id}`,
					),
					...facts.map(fact =>
						h(
							Text,
							{
								key: fact,
								variant: 'text-sm/medium',
								color: 'text-muted',
								numberOfLines: 1,
							},
							fact,
						),
					),
				),
			),
			h(
				View,
				{ style: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } },
				h(Button, {
					text: 'GitHub',
					size: 'sm',
					variant: 'primary',
					icon: asset('LinkIcon'),
					onPress: onGithub,
				}),
				h(Button, {
					text: 'Profile',
					size: 'sm',
					variant: 'secondary',
					icon: asset('UserIcon') ?? asset('FriendsIcon'),
					onPress: onProfile,
				}),
				h(Button, {
					text: 'Copy ID',
					size: 'sm',
					variant: 'secondary',
					icon: asset('CopyIcon'),
					onPress: onCopyId,
				}),
			),
		),
	)
}

export function RepoCount() {
	const { View } = ReactNative
	const { Text } = Design
	const data = useStore()
	const unread = unreadCount(data, catalog)
	const fresh = newRepoCount(data, catalog)

	const bubble = (count: number, color: string) =>
		h(
			View,
			{
				style: {
					minWidth: 20,
					height: 20,
					paddingHorizontal: 6,
					borderRadius: 10,
					marginRight: 8,
					alignItems: 'center',
					justifyContent: 'center',
					backgroundColor: color,
				},
			},
			h(
				Text,
				{ variant: 'text-xs/bold', style: { color: '#FFFFFF' } },
				count > 99 ? '99+' : String(count),
			),
		)

	return h(
		View,
		{ style: { flexDirection: 'row', alignItems: 'center' } },
		fresh > 0 && bubble(fresh, '#5865F2'),
		unread > 0 && bubble(unread, '#F23F42'),
		h(
			Text,
			{ variant: 'text-md/medium', color: 'text-muted' },
			String(catalog.length),
		),
	)
}

type BadgeShape = 'circle' | 'triangle' | 'diamond' | 'star'
type BadgeTone = {
	fill: string
	border: string
	text: string
	shape?: BadgeShape
	shapeColor?: string
}

const RARITY_COMMON: BadgeTone = {
	fill: '#242426',
	border: '#64656A',
	text: '#FFFFFF',
	shape: 'circle',
}
const RARITY_RARE: BadgeTone = {
	fill: '#15183B',
	border: '#4A53C0',
	text: '#FFFFFF',
	shape: 'triangle',
}
const RARITY_EPIC: BadgeTone = {
	fill: '#25153A',
	border: '#E255C0',
	text: '#FFFFFF',
	shape: 'diamond',
}
const RARITY_MYTHIC: BadgeTone = {
	fill: '#3D1A04',
	border: '#C78F66',
	text: '#F8C29C',
	shape: 'star',
}
export const COPY_TONES: Record<CopyKind, BadgeTone> = {
	latest: {
		fill: '#0E2A1B',
		border: '#2D9D5B',
		text: '#FFFFFF',
		shape: 'circle',
		shapeColor: '#4ADE80',
	},
	older: {
		fill: '#33250A',
		border: '#D9A441',
		text: '#FFFFFF',
		shape: 'triangle',
		shapeColor: '#F5B94A',
	},
	same: { fill: '#1E1E20', border: '#2F2F31', text: '#FFFFFF' },
	similar: {
		fill: '#15183B',
		border: '#4A53C0',
		text: '#FFFFFF',
		shape: 'diamond',
		shapeColor: '#8C95FF',
	},
}

export const SECONDARY: BadgeTone = {
	fill: '#1E1E20',
	border: '#2F2F31',
	text: '#FFFFFF',
}
const EXPRESSIVE: BadgeTone = {
	fill: '#FFFFFF',
	border: '#FFFFFF',
	text: '#3A3B3D',
}
const WARNING: BadgeTone = {
	fill: '#DA373C',
	border: '#DA373C',
	text: '#FFFFFF',
}

const subject = (color: string): BadgeTone => ({
	fill: '#1E1E20',
	border: color,
	text: '#FFFFFF',
	shape: 'circle',
	shapeColor: color,
})

const BADGE_TONES: Record<string, BadgeTone> = {
	ai: subject('#A66BFF'),
	fun: subject('#F0B232'),
	games: subject('#3BA55D'),
	media: subject('#EB459E'),
	music: subject('#57F287'),
	social: subject('#5865F2'),
	chat: subject('#7983F5'),
	voice: subject('#00D8D6'),
	privacy: subject('#00B0F4'),
	security: subject('#F57731'),
	customization: subject('#FEE75C'),
	moderation: subject('#9B59B6'),
	accessibility: subject('#1ABC9C'),
	productivity: subject('#3498DB'),
	devtools: subject('#E255C0'),
	translation: subject('#2ECC71'),
	notifications: subject('#FAA61A'),
	profile: subject('#FF73FA'),
	fixes: subject('#95A5A6'),
	fonts: subject('#4DA3FF'),
	ports: RARITY_COMMON,
	themes: RARITY_COMMON,
	icons: RARITY_COMMON,
	utility: RARITY_COMMON,
	popular: RARITY_RARE,
	active: RARITY_RARE,
	new: RARITY_RARE,
	trusted: RARITY_RARE,
	maintainer: RARITY_RARE,
	developer: RARITY_EPIC,
	reviewed: RARITY_EPIC,
	contributor: RARITY_EPIC,
	official: RARITY_MYTHIC,
	'valenced team': RARITY_MYTHIC,
	'built in repo': RARITY_MYTHIC,
	'plugin browser author': RARITY_MYTHIC,
	verified: RARITY_MYTHIC,
	beta: SECONDARY,
	unmaintained: WARNING,
	deprecated: WARNING,
	caution: WARNING,
	archived: WARNING,
	unsafe: WARNING,
}

const MAX_BADGES = 12

function BadgeShapeIcon({
	shape,
	color,
}: {
	shape: BadgeShape
	color: string
}) {
	const { Image, View } = ReactNative
	const gap = { marginRight: 4 }
	if (shape === 'circle')
		return h(View, {
			style: {
				...gap,
				width: 7,
				height: 7,
				borderRadius: 4,
				backgroundColor: color,
			},
		})
	if (shape === 'triangle') {
		return h(View, {
			style: {
				...gap,
				width: 0,
				height: 0,
				borderLeftWidth: 4,
				borderRightWidth: 4,
				borderBottomWidth: 7,
				borderLeftColor: 'transparent',
				borderRightColor: 'transparent',
				borderBottomColor: color,
			},
		})
	}
	if (shape === 'diamond')
		return h(View, {
			style: {
				...gap,
				width: 6,
				height: 6,
				backgroundColor: color,
				transform: [{ rotate: '45deg' }],
			},
		})
	const star = asset('StarIcon')
	return star
		? h(Image, {
				source: star,
				style: { ...gap, width: 9, height: 9, tintColor: color },
			})
		: null
}

export const NEW_REPO_TONE: BadgeTone = {
	fill: '#1E2250',
	border: '#5865F2',
	text: '#C9CDFB',
	shape: 'circle',
}
export const NEW_KIND_TONES: Record<PluginKind, BadgeTone> = {
	plugins: {
		fill: '#16301F',
		border: '#3BA55D',
		text: '#B6F2C6',
		shape: 'circle',
	},
	themes: {
		fill: '#2A1F3F',
		border: '#A66BFF',
		text: '#DCC8FF',
		shape: 'circle',
	},
	icons: {
		fill: '#3A2E12',
		border: '#F0B232',
		text: '#FFE2A0',
		shape: 'circle',
	},
	fonts: {
		fill: '#10263F',
		border: '#4DA3FF',
		text: '#C2E0FF',
		shape: 'circle',
	},
}

export function Badge({
	label,
	tone: given,
}: {
	label: string
	tone?: BadgeTone
}) {
	const { View } = ReactNative
	const { Text } = Design
	const tone = given ?? BADGE_TONES[label.toLowerCase()] ?? EXPRESSIVE
	return h(
		View,
		{
			style: {
				flexDirection: 'row',
				alignItems: 'center',
				paddingHorizontal: 6,
				paddingVertical: 1,
				borderRadius: 999,
				borderWidth: 1,
				borderColor: tone.border,
				backgroundColor: tone.fill,
				marginRight: 4,
				marginBottom: 3,
			},
		},
		tone.shape
			? h(BadgeShapeIcon, {
					shape: tone.shape,
					color: tone.shapeColor ?? tone.text,
				})
			: null,
		h(
			Text,
			{
				variant: 'text-xs/bold',
				numberOfLines: 1,
				style: { color: tone.text, fontSize: 10, lineHeight: 13 },
			},
			label.toUpperCase(),
		),
	)
}

export function RepoBadges({ badges }: { badges: string[] }) {
	const { View } = ReactNative
	return h(
		View,
		{ style: { flexDirection: 'row', flexWrap: 'wrap' } },
		...badges
			.slice(0, MAX_BADGES)
			.map(label => h(Badge, { key: label, label })),
	)
}
