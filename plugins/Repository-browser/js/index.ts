import * as settings from '@valenced/discord/modules/settings'
import { formatVersion } from '@valenced/plugins/utils'
import { ReactNative } from '@valenced/react'
import { Browser } from './browser'
import { RepoCount } from './components'
import { bindStore, checkedRecently, checkUpdates, restore } from './data'
import {
	bindReporter,
	clearProblems,
	icon,
	KEY,
	POLL_INTERVAL,
	reportError,
	setSelfVersion,
	watermark,
} from './shared'

export default plugin({
	jsonStorage: {
		load: true,
		default: {
			seen: {},
			ack: 0,
			snaps: {},
			remote: null,
			known: null,
			newRepos: {},
			installedAt: {},
			updatesSeen: null,
			alerts: {},
			muted: {},
			haptics: true,
			compact: false,
			exploreAll: false,
			warned: false,
			scanBeforeInstall: false,
			overlapWarning: true,
		},
	},
	SettingsComponent: Browser,
	start({ cleanup, plugin, jsonStorage }) {
		try {
			if (plugin.startedLate) plugin.requireReload()
			bindStore(jsonStorage)
			bindReporter(error => plugin.reportError(error))
			setSelfVersion(formatVersion(plugin.manifest.version))
			restore()

			const undo: (() => void)[] = []
			let retry: ReturnType<typeof setTimeout> | undefined
			let attempts = 0
			let stopped = false

			const poll = () =>
				checkUpdates().then(
					() => clearProblems('check for updates'),
					error => reportError(error, 'check for updates'),
				)
			poll().then(() => settings.refreshSettings())

			const interval = setInterval(poll, POLL_INTERVAL)
			const appState = ReactNative.AppState.addEventListener(
				'change',
				(next: string) => {
					if (next === 'active' && !checkedRecently()) poll()
				},
			)

			const valencedSectionExists = () => {
				try {
					settings.addSettingsItemToSection('VALENCED', items => items)()
					return true
				} catch {
					return false
				}
			}

			const placeSection = () => {
				if (stopped) return
				if (!valencedSectionExists()) {
					attempts++
					if (attempts < 20) Promise.resolve().then(placeSection)
					else if (attempts < 500) retry = setTimeout(placeSection, 20)
					return
				}
				undo.push(
					settings.registerSettingsSection
						? settings.registerSettingsSection(KEY, {
								label: 'Plugin Browser',
								settings: [KEY],
								index: 1,
							})
						: settings.addSettingsItemToSection('VALENCED', KEY),
				)
				settings.refreshSettings()
			}

			const off = settings.onSettingsModulesLoaded(() => {
				undo.push(
					settings.registerSettingsItems({
						[KEY]: {
							type: 'route',
							parent: null,
							IconComponent: () => icon('ic_browse_channel'),
							useTitle: () => 'Community Plugins',
							useTrailing: RepoCount,
							screen: { route: KEY, getComponent: () => Browser },
						},
					}),
				)
				placeSection()
			})

			cleanup(off, () => {
				stopped = true
				clearTimeout(retry)
				clearInterval(interval)
				appState.remove()
				undo.splice(0).forEach(fn => fn())
				settings.refreshSettings()
			})
		} catch (e) {
			plugin.reportError(watermark(e, 'start Plugin Browser'))
		}
	},
})
