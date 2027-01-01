import { Design } from '@valenced/discord/design'
import { asset, h, KINDS } from '../shared'
import { updatedGroups, updateItems } from './news'
import type { Feed } from './news'
import type { Ctx } from './use-browser'

export function UpdatesPage(b: Ctx, feed: Feed) {
	const { Button, Stack, Text } = Design
	const items = KINDS.flatMap(item => updateItems(b, item.id))

	return [
		items.length
			? h(
					Stack,
					{ key: 'updates', spacing: 12 },
					h(
						Text,
						{ variant: 'text-md/semibold', color: 'text-muted' },
						`${items.length} ${items.length === 1 ? 'update' : 'updates'} available`,
					),
					h(Button, {
						text: `Update all (${items.length})`,
						variant: 'primary',
						icon: asset('DownloadIcon'),
						onPress: () => b.runUpdate(items.map(entry => entry.plugin.id)),
					}),
					...items.map(entry => b.pluginCard(entry.repo, entry.plugin)),
				)
			: h(
					Stack,
					{ key: 'current', spacing: 12 },
					h(
						Text,
						{ variant: 'text-md/medium', color: 'text-muted' },
						'Everything you installed is up to date.',
					),
					h(Button, {
						text: 'Check again',
						variant: 'secondary',
						icon: asset('RetryIcon'),
						loading: b.refreshing,
						disabled: b.refreshing,
						onPress: b.refreshAll,
					}),
				),
		...updatedGroups(b, feed),
	]
}
