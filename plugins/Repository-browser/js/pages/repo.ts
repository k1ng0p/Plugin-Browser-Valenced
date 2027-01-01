import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import { RepoAvatar, RepoBadges, TipNote } from '../components'
import { listings, openUserProfile, repoOwner } from '../data'
import { lastScan, VERDICTS } from '../scan'
import {
	ago,
	asset,
	fail,
	friendlyError,
	h,
	hostOf,
	icon,
	KINDS,
} from '../shared'
import { putRepos } from '../valenced'
import { KIND_ICONS, pluralKind } from './rows'
import type { Repo } from '../shared'
import type { Ctx } from './use-browser'

export function RepoPage(b: Ctx, repo: Repo) {
	const { Button, Card, Stack, TableRowGroup, TableSwitchRow, Text } = Design
	const { View } = ReactNative
	const tab = b.repoKind
	const listing = listings.get(repo.url)
	const entry = b.addedRepo(repo.url)
	const visible = b.sortPlugins(
		(listing?.plugins ?? [])
			.filter(plugin => b.inKind(repo, plugin, tab) && b.pluginMatches(plugin))
			.map(plugin => ({ repo, plugin })),
	)

	const busyScan = b.scan?.url === repo.url
	const previousScan = lastScan(repo.url)
	const badges = repo.badges ?? []
	const present = KINDS.filter(item => b.countOf(repo, item.id) > 0)
	const kindButtons =
		present.length > 1
			? present.map(item =>
					h(Button, {
						key: item.id,
						text: `${item.label} ${b.countOf(repo, item.id)}`,
						size: 'sm',
						variant: item.id === tab ? 'primary' : 'secondary',
						icon: KIND_ICONS[item.id].map(asset).find(Boolean),
						onPress: () => b.setRepoKind(item.id),
					}),
				)
			: []

	const quickRow = h(
		View,
		{ style: { gap: 6 } },
		h(
			View,
			{ style: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } },
			repo.discord
				? h(Button, {
						text: 'Author',
						size: 'sm',
						variant: 'secondary',
						icon: asset('UserIcon') ?? asset('FriendsIcon'),
						onPress: () => openUserProfile(repo.discord!),
					})
				: null,
			listing && !listing.err
				? h(Button, {
						text: busyScan
							? `Cancel scan${b.scan?.total ? ` ${b.scan.done}/${b.scan.total}` : ''}`
							: 'Scan',
						size: 'sm',
						variant: 'secondary',
						icon: asset('ShieldIcon'),
						disabled: !!b.scan && !busyScan,
						onPress: busyScan ? b.cancelScan : () => b.openScan(repo),
					})
				: null,
			h(Button, {
				text: 'Source',
				size: 'sm',
				variant: 'secondary',
				icon: asset('LinkIcon'),
				onPress: () => ReactNative.Linking.openURL(repo.source ?? repo.url),
			}),
			h(Button, {
				text: 'Alerts',
				size: 'sm',
				variant: 'secondary',
				icon: asset('BellIcon'),
				onPress: () => b.openRepoAlerts(repo),
			}),
			...kindButtons,
		),
		previousScan
			? h(
					Text,
					{ variant: 'text-xs/medium', color: 'text-muted' },
					`Last scan: ${VERDICTS[previousScan.verdict]} \u2022 ${ago(previousScan.at)}`,
				)
			: null,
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
					h(
						Text,
						{ variant: 'heading-lg/semibold', numberOfLines: 2 },
						listing?.name ?? repo.url,
					),
					h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-muted',
							numberOfLines: 1,
						},
						`${hostOf(repo.url)} \u2022 ${(repo.discord && b.authorNames[repo.discord]) || repoOwner(repo)}`,
					),
					listing?.at && !listing.err
						? h(
								Text,
								{ variant: 'text-xs/medium', color: 'text-muted' },
								`${listing.stale ? 'Last updated' : 'Updated'} ${ago(listing.at)}`,
							)
						: null,
				),
			),
			listing?.description
				? h(Text, { variant: 'text-md/medium' }, listing.description)
				: null,
			badges.length ? h(RepoBadges, { badges }) : null,
			quickRow,
		),
		repo.builtIn
			? h(
					Text,
					{ key: 'repo', variant: 'text-sm/medium', color: 'text-muted' },
					"Built in. It's always on and can't be turned off or removed.",
				)
			: entry
				? h(
						TableRowGroup,
						{ key: 'repo' },
						h(TableSwitchRow, {
							label: entry.enabled
								? 'Repository enabled'
								: 'Repository disabled',
							subLabel: entry.enabled
								? 'Added to Valenced'
								: 'Turn on to install its plugins',
							icon: icon(entry.enabled ? 'CircleCheckIcon' : 'CircleXIcon'),
							value: entry.enabled,
							onValueChange: (value: boolean) =>
								putRepos(entry.url, value)
									.then(b.syncState)
									.catch(error =>
										fail(error, `${value ? 'enable' : 'disable'} repository`, [
											`Repository: ${entry.url}`,
										]),
									),
						}),
					)
				: h(Button, {
						key: 'repo',
						text: 'Add to Valenced',
						variant: 'primary',
						icon: asset('DownloadIcon'),
						onPress: () => b.addToValenced(repo),
					}),
	]

	if (listing?.err) {
		const message = `Failed to load: ${friendlyError(listing.err)}. Use Refresh above to try again.`
		return [
			...header,
			h(Text, { key: 'err', variant: 'text-md/medium' }, message),
			listing.tooLarge
				? h(Button, {
						key: 'large',
						text: 'Load anyway',
						variant: 'secondary',
						onPress: () => b.loadAnyway(repo, true),
					})
				: null,
		]
	}

	return [
		...header,
		h(
			Stack,
			{ key: 'plugins', spacing: 12 },
			h(
				Text,
				{ variant: 'text-md/semibold', color: 'text-muted' },
				`This repository comes with ${pluralKind(tab, b.countOf(repo, tab))}`,
			),
			!entry?.enabled &&
				h(
					Text,
					{ key: 'hint', variant: 'text-sm/medium', color: 'text-muted' },
					'Add this repository to Valenced to install its plugins.',
				),
			visible.length > 1 &&
				!b.selecting &&
				h(TipNote, {
					key: 'tip',
					text: 'Tap and hold any plugin to select it, then install or uninstall several plugins at once.',
				}),
			b.sortNote(visible.map(item => b.pluginRank(item.repo, item.plugin))),
			b.needle && !visible.length && b.noMatches(),
			...visible
				.slice(0, b.limit)
				.map(item => b.pluginCard(item.repo, item.plugin)),
			b.moreButton(visible.length),
		),
	]
}
