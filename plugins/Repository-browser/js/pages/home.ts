import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import {
	NoteBanner,
	Notice,
	OverviewGrid,
	ProfileCard,
	RepoAvatar,
} from '../components'
import { catalog, listings, openUserProfile } from '../data'
import {
	asset,
	copyToClipboard,
	getSelfVersion,
	h,
	icon,
	KINDS,
	OWNER_GITHUB,
	OWNER_ID,
	OWNER_REPO,
	recentProblems,
	SOURCE_URL,
	showProblems,
} from '../shared'
import { KIND_ICONS, reloadRow, scanAllRow } from './rows'
import type { Section } from '../components'
import type { PluginKind } from '../shared'
import type { Ctx } from './use-browser'

export function HomePage(b: Ctx) {
	const { TableRow, TableRowGroup } = Design
	const installed = b.state?.installed.size ?? 0
	const open = (section: Section, kind?: PluginKind) => {
		if (kind) b.setKind(kind)
		b.setSection(section)
	}
	const tile = (
		label: string,
		value: number,
		onPress: () => void,
		icon?: unknown,
	) => ({ label, value, icon, onPress })
	const kindTiles = KINDS.map((item, index) =>
		tile(
			item.label,
			b.stats[index]?.value ?? 0,
			() => open('browse', item.id),
			KIND_ICONS[item.id].map(asset).find(Boolean),
		),
	)
	const problems = recentProblems().length

	return [
		h(ProfileCard, {
			key: 'profile',
			id: OWNER_ID,
			facts: [
				getSelfVersion() ? `Plugin Browser v${getSelfVersion()}` : '',
				KINDS.map(
					item =>
						[b.countOf(OWNER_REPO, item.id), item.label.toLowerCase()] as const,
				)
					.filter(([count]) => count > 0)
					.map(([count, label]) => `${count} ${label}`)
					.join(' \u00b7 '),
			].filter(Boolean),
			avatar: h(RepoAvatar, {
				repo: { url: SOURCE_URL, discord: OWNER_ID },
				epoch: b.epoch,
				person: true,
				size: 72,
			}),
			onGithub: () => ReactNative.Linking.openURL(OWNER_GITHUB),
			onProfile: () => openUserProfile(OWNER_ID),
			onCopyId: () => copyToClipboard(OWNER_ID),
		}),
		reloadRow(b),
		h(Notice, { key: 'notice' }),
		b.note ? h(NoteBanner, { key: 'note', note: b.note }) : null,
		h(OverviewGrid, {
			key: 'overview',
			installed: tile(
				'Installed',
				installed,
				() => open('installed'),
				asset('CircleCheckIcon'),
			),
			repos: tile(
				catalog.length === 1 ? 'Repository' : 'Repositories',
				catalog.length,
				() => open('browse'),
				['GlobeEarthIcon', 'ic_browse_channel'].map(asset).find(Boolean),
			),
			kinds: kindTiles,
			loading: catalog.filter(repo => !listings.get(repo.url)).length,
		}),
		h(
			TableRowGroup,
			{ key: 'tools', title: 'Tools' },
			scanAllRow(b),
			h(TableRow, {
				key: 'about',
				label: 'About Plugin Browser',
				subLabel: 'Author, source and how to get your repository listed',
				icon: icon('InfoIcon', 'CircleInformationIcon'),
				arrow: true,
				onPress: b.openAbout,
			}),
			h(TableRow, {
				key: 'settings',
				label: 'Settings',
				subLabel: 'Notifications, security and feedback',
				icon: icon('SettingsIcon'),
				arrow: true,
				onPress: () => open('settings'),
			}),
		),
		problems
			? h(
					TableRowGroup,
					{ key: 'problems', title: 'Diagnostics' },
					h(TableRow, {
						label: `Recent problems (${problems})`,
						subLabel: 'See what went wrong and copy the log to share',
						arrow: true,
						onPress: showProblems,
					}),
				)
			: null,
	]
}
