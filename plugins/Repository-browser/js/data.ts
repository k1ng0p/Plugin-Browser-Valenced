import { ImportTrackerModuleId } from '@valenced/discord/common/import-tracker'
import { LoggerModuleId } from '@valenced/discord/common/logger'
import { Stores, withStoreName } from '@valenced/discord/flux'
import { filters, lookupModule } from '@valenced/modules/finders'
import { ReactNative } from '@valenced/react'
import { available, providedIds, refreshAvailable } from './valenced'
import { ALERT_MODES, AVATAR_TTL, BUILT_IN_REPO, OWNER_REPO, KINDS, MAX_REQUESTS, RECHECK_AFTER_FOCUS, REMOTE_LIST, asObject, clearProblems, dropProblems, errorMessage, hostOf, indexUrl, isRemote, kindOf, reportError, setHaptics, slash, sleep, UNOFFICIAL_WARNING, warnUnofficial } from './shared'
import type { AlertMode, ListedPlugin, Listing, Note, PluginKind, Repo } from './shared'

export type SeenEntry = {
	sig: string
	versions: Record<string, string>
	news: Record<string, number>
	updates: Record<string, { at: number; from: string; to: string }>
	meta: Record<string, { added?: number; updated?: number }>
	ever?: string[]
}

type StoreData = {
	seen: Record<string, SeenEntry>
	ack: number
	snaps: Record<string, { at: number; data: Listing }>
	remote: { repos: Repo[]; note?: Note | null } | null
	known: string[] | null
	newRepos: Record<string, number>
	installedAt: Record<string, number>
	updatesSeen: Record<string, Record<string, number>> | null
	alerts: Record<string, AlertMode>
	alertDefault?: AlertMode
	pinned: string[]
	hidden: string[]
	muted: Record<string, PluginKind[]>
	haptics?: boolean
	compact?: boolean
	warned?: boolean
	scanBeforeInstall?: boolean
	overlapWarning?: boolean
	disabledAll?: string[]
}

type JsonStore = {
	cache: unknown
	loaded?: boolean
	get?: () => Promise<unknown>
	set: (value: unknown, flush?: boolean) => Promise<unknown>
	use: () => any
}

let store: JsonStore
let writes: Promise<unknown> = Promise.resolve()

export const bindStore = (jsonStorage: JsonStore) => {
	store = jsonStorage
}

export const useStore = (): Partial<StoreData> | undefined => store.use()

// the storage file is read in the background, anything written before that would replace it with defaults
async function whenLoaded() {
	for (let waited = 0; store.loaded === false && waited < 5000; waited += 25) await sleep(25)
	if (store.loaded === false) await store.get?.()
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

export function readStore(): StoreData {
	const raw = asObject(store.cache)
	return {
		seen: asObject(raw.seen),
		ack: typeof raw.ack === 'number' ? raw.ack : 0,
		snaps: asObject(raw.snaps),
		remote: raw.remote && typeof raw.remote === 'object' ? raw.remote : null,
		known: Array.isArray(raw.known) ? raw.known : null,
		newRepos: asObject(raw.newRepos),
		installedAt: asObject(raw.installedAt),
		updatesSeen: raw.updatesSeen && typeof raw.updatesSeen === 'object' ? raw.updatesSeen : null,
		alerts: asObject(raw.alerts),
		alertDefault: raw.alertDefault in ALERT_MODES ? raw.alertDefault : undefined,
		pinned: strings(raw.pinned),
		hidden: strings(raw.hidden),
		muted: asObject(raw.muted),
		haptics: typeof raw.haptics === 'boolean' ? raw.haptics : undefined,
		compact: typeof raw.compact === 'boolean' ? raw.compact : undefined,
		warned: raw.warned === true,
		scanBeforeInstall: raw.scanBeforeInstall === true,
		overlapWarning: raw.overlapWarning !== false,
		disabledAll: Array.isArray(raw.disabledAll) ? raw.disabledAll.filter((id: unknown): id is string => typeof id === 'string') : undefined,
	}
}

// writes run one after another so two overlapping updates can't overwrite each other
export function update(change: (data: StoreData) => Partial<StoreData>) {
	const job = writes.then(async () => {
		await whenLoaded()
		const current = readStore()
		const patch = change(current)
		// only what is being changed is compared, the whole store holds a snapshot of every repository
		const keys = Object.keys(patch) as (keyof StoreData)[]
		const changed = keys.length ? keys.some(key => JSON.stringify(patch[key]) !== JSON.stringify(current[key])) : JSON.stringify(current) !== JSON.stringify(store.cache)
		if (changed) await store.set({ ...current, ...patch }, true)
	})
	writes = job.catch(error => reportError(error, 'save settings'))
	return writes
}

export const save = (patch: Partial<StoreData>) => update(() => patch)

// Valenced doesn't say when a plugin was installed, so it is the time it was first seen installed
// a plugin that is gone is forgotten, so installing it again counts as new
export function stampInstalled(ids: string[]) {
	const { installedAt } = readStore()
	if (ids.length === Object.keys(installedAt).length && ids.every(id => id in installedAt)) return
	return update(data => ({ installedAt: Object.fromEntries(ids.map(id => [id, data.installedAt[id] ?? Date.now()])) }))
}

export const setAlertMode = (url: string, mode: AlertMode) => update(data => ({ alerts: { ...data.alerts, [url]: mode } }))

export const clearAlertMode = (url: string) => update(data => ({ alerts: Object.fromEntries(Object.entries(data.alerts).filter(([key]) => key !== url)) }))

export const setAlertDefault = (mode: AlertMode) => save({ alertDefault: mode })

// a repository's own setting wins over the default for all repositories
export const modeOf = (data: Partial<StoreData> | undefined, url: string): AlertMode => data?.alerts?.[url] ?? data?.alertDefault ?? 'all'

export const setKindMuted = (url: string, kind: PluginKind, muted: boolean) =>
	update(data => {
		const rest = (data.muted[url] ?? []).filter(item => item !== kind)
		return { muted: { ...data.muted, [url]: muted ? [...rest, kind] : rest } }
	})

export function dismiss(kind: 'news' | 'updates', url: string, id: string) {
	return update(data => {
		const entry = data.seen[url]
		if (!entry?.[kind]?.[id]) return {}
		const remaining = { ...entry[kind] }
		delete remaining[id]
		return { seen: { ...data.seen, [url]: { ...entry, [kind]: remaining } } }
	})
}

// one write for a whole list, so clearing a section doesn't save the store once per row
export const dismissMany = (kind: 'news' | 'updates', items: { url: string; id: string }[]) =>
	update(data => {
		const seen = { ...data.seen }
		for (const { url, id } of items) {
			const entry = seen[url]
			if (!entry?.[kind]?.[id]) continue
			const remaining = { ...entry[kind] }
			delete remaining[id]
			seen[url] = { ...entry, [kind]: remaining }
		}
		return { seen }
	})

export const dismissAll = (kind: 'news' | 'updates') =>
	update(data => ({ seen: Object.fromEntries(Object.entries(data.seen).map(([url, entry]) => [url, { ...entry, [kind]: {} }])) }))

export function dismissRepo(url: string) {
	return update(data => {
		const newRepos = { ...data.newRepos }
		delete newRepos[url]
		return { newRepos }
	})
}

const ackOf = (data?: Partial<StoreData>) => (typeof data?.ack === 'number' ? data.ack : 0)

function kindOfId(repo: Repo, id: string): PluginKind {
	const plugin = listings.get(repo.url)?.plugins.find(item => item.id === id)
	return plugin ? kindOf(plugin, repo.kinds) : 'plugins'
}

export function unreadCount(data: Partial<StoreData> | undefined, catalog: Repo[]) {
	const seen = asObject(data?.seen)
	const muted = asObject(data?.muted)
	const updatesSeen = asObject(data?.updatesSeen)
	const ack = ackOf(data)

	let total = 0
	for (const repo of catalog) {
		const mode = modeOf(data, repo.url)
		const off: PluginKind[] = Array.isArray(muted[repo.url]) ? muted[repo.url] : []
		// a muted kind can only be told apart once the repository's listing is loaded
		const audible = (id: string) => !off.length || (listings.has(repo.url) && !off.includes(kindOfId(repo, id)))
		if (mode === 'all' || mode === 'news') total += Object.entries<number>(asObject(seen[repo.url]?.news)).filter(([id, at]) => at > ack && audible(id)).length
		if (mode === 'all' || mode === 'updates')
			total += Object.entries<number>(asObject(updatesSeen[repo.url])).filter(([key, at]) => at > ack && audible(key.slice(0, key.lastIndexOf('@')))).length
	}
	return total
}

export function newRepoCount(data: Partial<StoreData> | undefined, catalog: Repo[]) {
	const ack = ackOf(data)
	return Object.entries<number>(asObject(data?.newRepos)).filter(([url, at]) => at > ack && catalog.some(repo => repo.url === url)).length
}

// the epoch goes into image urls so changed pictures don't come from the image cache
let avatarEpoch = Date.now()
type DiscordUser = { avatar: string | null; name: string | null; username: string | null; epoch: number }
const discordUsers = new Map<string, DiscordUser>()
const lookups = new Map<string, Promise<DiscordUser>>()

export function freshAvatarEpoch(force = false) {
	if (force || Date.now() - avatarEpoch > AVATAR_TTL) avatarEpoch = Date.now()
	return avatarEpoch
}

export const cachedAvatar = (id: string) => discordUsers.get(id)?.avatar ?? null

function knownUser(id: string) {
	try {
		return Stores.UserStore?.getUser?.(id)
	} catch {
		// the store may not know this user yet
		return undefined
	}
}

// every avatar on screen asks for its person, so the same one is looked up once at a time
export function discordUser(id: string) {
	const cached = discordUsers.get(id)
	if (cached?.epoch === avatarEpoch) return Promise.resolve(cached)
	let lookup = lookups.get(id)
	if (!lookup) {
		lookup = fetchDiscordUser(id).finally(() => lookups.delete(id))
		lookups.set(id, lookup)
	}
	return lookup
}

async function fetchDiscordUser(id: string) {
	let hash: string | null | undefined
	let name: string | null | undefined
	let username: string | null | undefined
	try {
		const [http] = lookupModule(filters.withProps('HTTP', 'post'))
		const body = (await http.HTTP.get({ url: `/users/${id}` }))?.body
		hash = body?.avatar ?? null
		name = body?.global_name ?? body?.username
		username = body?.username
	} catch {
		// the request failed, the store copy below is the fallback
		const user = knownUser(id)
		hash = user?.avatar
		name = user?.globalName ?? user?.username
		username = user?.username
	}

	// a person that can't be found is remembered too, so remounting the lists doesn't ask again
	const avatar = hash ? `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=128` : null
	const found: DiscordUser = { avatar, name: name ?? null, username: username ?? null, epoch: avatarEpoch }
	discordUsers.set(id, found)
	return found
}

export function githubAvatar(url: string | undefined, epoch: number) {
	const match = url?.match(/^https:\/\/(?:github\.com|([^./]+)\.github\.io)\/([^/]+)/)
	return match ? `https://github.com/${match[1] ?? match[2]}.png?size=96&v=${epoch}` : undefined
}

const authors = new Map<string, { name: string; ids: string[] }>()

export function parseAuthor(raw = '') {
	let parsed = authors.get(raw)
	if (!parsed) {
		const author = raw.trim()
		const start = author.search(/[<(]/)
		const name = (start === -1 ? author : author.slice(0, start)).trim() || author.slice(0, 60) || 'unknown'
		const ids = (author.match(/<\d{17,20}>/g) ?? []).map(entry => entry.slice(1, -1))
		parsed = { name, ids }
		authors.set(raw, parsed)
	}
	return parsed
}

export function repoOwner(repo: Repo) {
	const address = repo.source ?? repo.url
	const match = address.match(/^https:\/\/(?:github\.com\/([^/]+)|([^./]+)\.github\.io)/)
	return match ? (match[1] ?? match[2]) : (address.match(/^https:\/\/([^/]+)/)?.[1] ?? address)
}

let profileSheet: ((props: { userId: string }) => void) | undefined

// the same sheet Valenced opens for plugin authors
function findProfileSheet() {
	const named = filters.withName('showUserProfileActionSheet')
	const { ordered, relative } = filters.withDependencies
	const storeId = (name: string) => lookupModule(withStoreName(name))[1]

	try {
		const exact = lookupModule(
			named.and(filters.withDependencies(ordered([LoggerModuleId, storeId('UserStore'), relative(1), relative(2), relative(3), ImportTrackerModuleId]))),
		)[0]
		if (exact) return exact
	} catch {
		// the exact match depends on Discord's module layout, the name alone is the fallback
	}

	try {
		return lookupModule(named)[0]
	} catch {
		// no profile sheet in this build, openUserProfile opens the link instead
		return undefined
	}
}

export function openUserProfile(userId: string) {
	profileSheet ??= findProfileSheet()
	if (profileSheet) profileSheet({ userId })
	else ReactNative.Linking.openURL(`https://discord.com/users/${userId}`)
}

export const catalog: Repo[] = []

// the remote list as it came in, the order and visibility on screen are worked out from it
let listed: Repo[] = []

// the author's repository comes first, then pinned ones, then the rest, Valenced's own goes last
// the first and the last place are fixed, so neither of those two can be pinned or hidden
const FIXED = [OWNER_REPO.url, BUILT_IN_REPO.url]

function arrangeCatalog(data: Pick<StoreData, 'pinned' | 'hidden'> = readStore()) {
	const urlOf = (repo: Repo) => slash(repo.url)
	const others = listed.filter(repo => !FIXED.includes(urlOf(repo)))
	const movable = data.pinned.filter(url => !FIXED.includes(url))
	const pinned = movable.flatMap(url => others.filter(repo => urlOf(repo) === url))
	const rest = others.filter(repo => !movable.includes(urlOf(repo)))
	catalog.splice(0, catalog.length, OWNER_REPO, ...[...pinned, ...rest].filter(repo => !data.hidden.includes(urlOf(repo))), BUILT_IN_REPO)
}

const toggled = (list: string[], url: string) => (list.includes(url) ? list.filter(item => item !== url) : [...list, url])

export const togglePinned = (url: string) =>
	update(data => {
		const pinned = toggled(data.pinned, url)
		arrangeCatalog({ pinned, hidden: data.hidden })
		return { pinned }
	})

export const toggleHidden = (url: string) =>
	update(data => {
		const hidden = toggled(data.hidden, url)
		arrangeCatalog({ pinned: data.pinned, hidden })
		return { hidden }
	})
// every write bumps the version, so what is worked out from the listings can tell when it is out of date
class Listings extends Map<string, Listing> {
	version = 0
	set(url: string, listing: Listing) {
		this.version++
		return super.set(url, listing)
	}
}
export const listings = new Listings()

const pending = new Map<string, Promise<void>>()
const waiting: (() => void)[] = []
let running = 0
let lastCheck = 0
let ready: Promise<unknown> = Promise.resolve()

export const checkedRecently = () => Date.now() - lastCheck < RECHECK_AFTER_FOCUS

const takeSlot = () => (running < MAX_REQUESTS ? (running++, Promise.resolve()) : new Promise<void>(go => waiting.push(go)))

function freeSlot() {
	const next = waiting.shift()
	if (next) next()
	else running--
}

// real indexes are a few hundred KB, a repository can still be let through by hand
const MAX_INDEX_BYTES = 20 * 1024 * 1024
const largeAllowed = new Set<string>()
export const allowLarge = (url: string) => largeAllowed.add(url)

const tooLarge = () => Object.assign(new Error('Repository is too large'), { permanent: true, tooLarge: true })

// the last ETag of each repository, so an unchanged one is answered with 304 and nothing to download or read
const etags = new Map<string, string>()

async function fetchIndex(url: string, attempt: number, timeout: number, conditional: boolean) {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), timeout)
	try {
		// the second attempt goes without ?t= in case the host dislikes query strings
		const target = indexUrl(url)
		const etag = conditional ? etags.get(url) : undefined
		const res = await fetch(attempt === 1 ? target : `${target}${target.includes('?') ? '&' : '?'}t=${Date.now()}`, { signal: controller.signal, headers: etag ? { 'If-None-Match': etag } : undefined })
		if (res.status === 304) return null
		if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, permanent: res.status < 500 && res.status !== 429 })
		const limited = !largeAllowed.has(url)
		if (limited && Number(res.headers.get('content-length')) > MAX_INDEX_BYTES) throw tooLarge()
		const body = await res.text()
		if (limited && body.length > MAX_INDEX_BYTES) throw tooLarge()
		const json = JSON.parse(body)
		if (!json?.plugins || typeof json.plugins !== 'object' || Array.isArray(json.plugins)) throw Object.assign(new Error('Not a Valenced repository'), { permanent: true })
		const tag = res.headers.get('etag')
		if (tag) etags.set(url, tag)
		else etags.delete(url)
		return json
	} finally {
		clearTimeout(timer)
	}
}

// null means the repository answered that nothing changed, which is only asked for when a good listing is already held
export async function fetchRepo(url: string, conditional = false) {
	const deadline = Date.now() + 45000
	let lastError: any
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			return await fetchIndex(url, attempt, Math.min(15000, deadline - Date.now()), conditional)
		} catch (e: any) {
			lastError = e
			if (e?.permanent || Date.now() >= deadline) break
		}
		if (attempt < 2) await sleep(500 * (attempt + 1))
	}
	throw lastError
}

const text = (value: any, max: number) => (typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, max) : undefined)
const shortLink = (value: any) => (typeof value === 'string' && value.length <= 300 ? value : undefined)

const trustedHosts = /(^|\.)(github\.com|githubusercontent\.com|discordapp\.com)$/

// remote icons are fetched by the app, so only the repository's own host and well-known CDNs are allowed
function safeIcon(value: any, repoUrl: string) {
	const link = shortLink(value)
	if (!link || !isRemote(link)) return link
	const host = hostOf(link)
	return host === hostOf(repoUrl) || trustedHosts.test(host) ? link : undefined
}

// repositories are written by other people, so only short, plain values get through
function cleanListing(raw: any, url: string): Listing {
	const plugins: ListedPlugin[] = []
	for (const item of Array.isArray(raw?.plugins) ? raw.plugins : []) {
		const id = text(item?.id, 100)
		if (!id || plugins.length >= 300) continue
		plugins.push({
			id,
			name: text(item.name, 80) || id,
			description: text(item.description, 400),
			author: text(item.author, 600),
			icon: safeIcon(item.icon, url),
			version: text(item.version, 40),
			size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : undefined,
			discord: (Array.isArray(item.discord) ? item.discord : []).map((entry: any) => text(entry, 40)).filter(Boolean).slice(0, 20) as string[],
			contributors: (Array.isArray(item.contributors) ? item.contributors : []).map((entry: any) => text(entry, 300)).filter(Boolean).slice(0, 10) as string[],
			requires: (Array.isArray(item.requires) ? item.requires : [])
				.map((entry: any) => text(entry, 100))
				.filter(Boolean)
				.slice(0, 20) as string[],
		})
	}
	return {
		at: typeof raw?.at === 'number' ? raw.at : undefined,
		name: text(raw?.name, 80) || url,
		description: text(raw?.description, 300),
		icon: safeIcon(raw?.icon, url),
		plugins,
	}
}

// every version's Discord requirement, newest first, empty when some version has none
function discordRanges(plugin: any, latest: any) {
	const ranges = [latest, ...Object.values<any>(plugin.versions ?? {})].map(build => build?.dependencies?.discord?.version)
	return ranges.every(range => typeof range === 'string') ? [...new Set<string>(ranges)] : []
}

function toListing(url: string, json: any): Listing {
	const plugins = Object.entries<any>(json.plugins)
		.filter(([, plugin]) => plugin && typeof plugin === 'object')
		.map(([id, plugin]) => {
			const version = plugin.channels?.latest
			const build = plugin.versions?.[version]
			return {
				id,
				name: plugin.name,
				description: plugin.description,
				author: plugin.author,
				icon: plugin.icon,
				version,
				contributors: plugin.contributors,
				discord: discordRanges(plugin, build),
				size: build?.size,
				requires: Object.entries<any>(build?.dependencies ?? {}).map(([dep, info]) => `${dep} ${info?.version ?? ''}${info?.optional ? ' (optional)' : ''}`.trim()),
			}
		})
	return cleanListing({ at: Date.now(), name: json.name, description: json.description, icon: json.icon, plugins }, url)
}

export function load(url: string) {
	const inProgress = pending.get(url)
	if (inProgress) return inProgress

	const job = takeSlot()
		.then(() => {
			const held = listings.get(url)
			return fetchRepo(url, !!held && !held.err && !held.stale)
		})
		.then(json => {
			if (!json) {
				clearProblems(`load ${url}`)
				const held = listings.get(url)
				// still current, so it counts as refreshed without touching the version the rest of the app watches
				if (held) held.at = Date.now()
				return
			}
			const fresh = toListing(url, json)
			clearProblems(`load ${url}`)
			const previous = listings.get(url)
			// one empty reply from a repository that had plugins is more likely an outage than a cleanup
			if (!fresh.plugins.length && previous?.plugins.length && !previous.err) listings.set(url, { ...previous, stale: 'Repository sent an empty list' })
			else listings.set(url, fresh)
		})
		.catch((e: any) => {
			const err = e?.name === 'AbortError' ? 'Request timed out' : errorMessage(e)
			reportError(e, `load ${url}`, [`Repository: ${url}`, `Index: ${indexUrl(url)}`, `Plugins listed before: ${listings.get(url)?.plugins.length ?? 0}`])
			const previous = listings.get(url)
			listings.set(url, previous && !previous.err ? { ...previous, stale: err, tooLarge: !!e?.tooLarge } : { name: url, plugins: [], err, tooLarge: !!e?.tooLarge })
		})
		.finally(() => {
			freeSlot()
			pending.delete(url)
		})
	pending.set(url, job)
	return job
}

function parseRepoList(json: any): Repo[] | null {
	const items = Array.isArray(json) ? json : json?.repos
	if (!Array.isArray(items)) return null

	const repos: Repo[] = []
	for (const item of items) {
		const url = typeof item?.url === 'string' ? item.url.trim() : ''
		if (!/^https:\/\/[^\s/]+/.test(url) || repos.some(repo => slash(repo.url) === slash(url))) continue

		const repo: Repo = { url: slash(url) }
		if (typeof item.source === 'string' && /^https:\/\//.test(item.source.trim())) repo.source = item.source.trim()
		if (typeof item.discord === 'string' && /^\d{15,25}$/.test(item.discord.trim())) repo.discord = item.discord.trim()

		const badges = (Array.isArray(item.badges) ? item.badges : [])
			.filter((badge: unknown): badge is string => typeof badge === 'string')
			.map((badge: string) => badge.trim().slice(0, 16))
			.filter(Boolean)
			.slice(0, 4)
		if (badges.length) repo.badges = badges

		const kinds: Record<string, PluginKind> = {}
		for (const [id, value] of Object.entries<any>(asObject(item.kinds))) {
			if (KINDS.some(kind => kind.id === value)) kinds[id.slice(0, 100)] = value
		}
		if (Object.keys(kinds).length) repo.kinds = kinds
		repos.push(repo)
	}
	return repos.length ? repos : null
}

function parseNote(value: unknown): Note | null {
	const raw = typeof value === 'string' ? { text: value } : asObject(value)
	const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 600) : ''
	if (!text) return null
	const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : ''
	return { ...(title && { title }), text, level: raw.level === 'warning' || raw.level === 'critical' ? raw.level : 'info' }
}

async function fetchRepoList() {
	for (let attempt = 0; attempt < 2; attempt++) {
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(), 10000)
		try {
			const res = await fetch(`${REMOTE_LIST}?t=${Date.now()}`, { signal: controller.signal })
			if (res.ok) {
				const json = await res.json()
				const repos = parseRepoList(json)
				clearProblems('load the repository list')
				clearProblems('read the repository list')
				return repos && { repos, note: parseNote(json?.note) }
			}
			if (res.status < 500) {
				reportError(Object.assign(new Error(`HTTP ${res.status}`), { status: res.status }), 'load the repository list', [`Address: ${REMOTE_LIST}`, 'The list of repositories could not be downloaded, the last saved list is used'])
				return null
			}
		} catch (e) {
			// offline or timed out keeps the saved list, but a list that can't be read is worth reporting
			if (e instanceof SyntaxError) reportError(e, 'read the repository list', [`Address: ${REMOTE_LIST}`, 'The file was downloaded but is not valid JSON'])
		} finally {
			clearTimeout(timer)
		}
		if (attempt === 0) await sleep(800)
	}
	return null
}

async function refreshCatalog() {
	const fetched = await fetchRepoList()
	if (!fetched) return
	const next = fetched.repos

	listed = next
	arrangeCatalog()
	await update(data => {
		const first = !data.known
		const known = new Set(data.known ?? next.map(repo => repo.url))
		const newRepos = { ...data.newRepos }
		if (!first) {
			for (const repo of next) {
				if (known.has(repo.url)) continue
				known.add(repo.url)
				newRepos[repo.url] = Date.now()
			}
		}

		const urls = new Set(next.map(repo => repo.url))
		const keep = (all: Record<string, any>) => Object.fromEntries(Object.entries(all).filter(([url]) => urls.has(url)))
		for (const url of Object.keys(newRepos)) if (!urls.has(url)) delete newRepos[url]

		return { remote: { repos: next, note: fetched.note }, known: [...known], newRepos, seen: keep(data.seen), snaps: keep(data.snaps) }
	})
}

function diffRepo(old: SeenEntry | undefined, listing: Listing): SeenEntry {
	const versions: Record<string, string> = {}
	for (const plugin of listing.plugins) versions[plugin.id] = plugin.version ?? ''
	const sig = JSON.stringify(Object.entries(versions).sort())

	if (!old) return { sig, versions, news: {}, updates: {}, meta: {}, ever: Object.keys(versions) }
	if (old.sig === sig) return old

	const now = Date.now()
	const news = { ...old.news }
	const updates = { ...old.updates }
	const meta = { ...old.meta }
	const ever = new Set(old.ever ?? Object.keys(old.versions))

	for (const plugin of listing.plugins) {
		const before = old.versions[plugin.id]
		if (before === undefined) {
			if (ever.has(plugin.id)) continue
			news[plugin.id] = now
			meta[plugin.id] = { ...meta[plugin.id], added: now }
		} else if (before !== versions[plugin.id]) {
			updates[plugin.id] = { at: now, from: before, to: versions[plugin.id] }
			meta[plugin.id] = { ...meta[plugin.id], updated: now }
		}
	}

	for (const id of Object.keys(old.versions)) {
		if (id in versions) continue
		delete news[id]
		delete updates[id]
		delete meta[id]
	}

	for (const id of Object.keys(versions)) ever.add(id)
	return { sig, versions, news, updates, meta, ever: [...ever].slice(-1000) }
}

const sameContent = (a?: Listing, b?: Listing) => JSON.stringify({ ...a, at: 0, saved: 0 }) === JSON.stringify({ ...b, at: 0, saved: 0 })

function trackUpdates(previous: StoreData['updatesSeen'], checked: Set<string>) {
	const first = !previous
	const updatesSeen = { ...previous }
	for (const url of checked) {
		const bucket: Record<string, number> = {}
		for (const info of available.values()) {
			if (info.repo !== url) continue
			const key = `${info.id}@${info.available}`
			bucket[key] = updatesSeen[url]?.[key] ?? (first ? 0 : Date.now())
		}
		updatesSeen[url] = bucket
	}
	return updatesSeen
}

export async function checkUpdates(only?: string[], onEach?: () => void) {
	await ready
	const inScope = (repo: Repo) => !only || only.includes(repo.url)
	const loadAll = (list: Repo[]) => Promise.all(list.map(repo => load(repo.url).then(onEach)))

	const catalogJob = only ? undefined : refreshCatalog()
	await loadAll(catalog.filter(inScope))
	await catalogJob
	await loadAll(catalog.filter(repo => inScope(repo) && !listings.has(repo.url)))
	const repos = catalog.filter(inScope)

	const checked = only
		? null
		: await refreshAvailable(catalog).catch(error => {
				reportError(error, 'check for plugin updates')
				return null
			})
	lastCheck = Date.now()
	if (checked) {
		clearProblems('check for plugin updates')
		// a repository that is no longer listed has nothing left to fail
		dropProblems(context => {
			const url = context.match(/^(?:load|refresh) (\S+)/)?.[1]
			return !!url && !catalog.some(repo => slash(repo.url) === slash(url))
		})
	}

	await update(data => {
		const seen = { ...data.seen }
		const snaps = { ...data.snaps }
		for (const repo of repos) {
			const listing = listings.get(repo.url)
			if (!listing || listing.err || listing.stale) continue
			seen[repo.url] = diffRepo(seen[repo.url], listing)
			if (!sameContent(snaps[repo.url]?.data, listing)) snaps[repo.url] = { at: Date.now(), data: listing }
		}
		return checked ? { seen, snaps, updatesSeen: trackUpdates(data.updatesSeen, checked) } : { seen, snaps }
	})
}

// puts the saved repository list and listing snapshots back, checkUpdates waits for this
export function restore() {
	ready = whenLoaded().then(() => {
		const data = readStore()
		setHaptics(data.haptics !== false)
		listed = parseRepoList(data.remote?.repos) ?? []
		arrangeCatalog(data)
		for (const [url, snap] of Object.entries<any>(data.snaps)) {
			if (catalog.some(repo => repo.url === url)) listings.set(url, { ...cleanListing(snap?.data, url), saved: snap?.at })
		}
		return update(() => ({}))
	})
}

let warningShown = false

export async function showFirstRunWarning() {
	if (warningShown) return
	warningShown = true
	await whenLoaded()
	if (readStore().warned) return
	const accepted = await warnUnofficial({
		title: 'Unofficial Plugin Browser',
		text: UNOFFICIAL_WARNING,
		confirmText: 'OK',
		cancelable: false,
	})
	// closed some other way, so it hasn't been read
	if (accepted) await save({ warned: true })
	else warningShown = false
}

export const isLegacy = (plugin: ListedPlugin) => (plugin.requires ?? []).some(entry => !entry.endsWith('(optional)') && entry.startsWith('revenge.'))

// requirements are listed as "id 1.2.0" or "id 1.2.0 (optional)"
// what a plugin needs that nothing installed or added to Valenced can give, ids Valenced itself provides are left out
export function missingDependencies(plugin: ListedPlugin, installed?: Map<string, unknown>) {
	const missing: string[] = []
	for (const entry of plugin.requires ?? []) {
		if (entry.endsWith('(optional)')) continue
		const id = entry.split(' ')[0]
		if (id.startsWith('revenge.')) {
			missing.push(`Built for Revenge Next (needs ${id}), it can't run on Valenced`)
			continue
		}
		if (id.startsWith('valenced.') || id === 'discord' || installed?.has(id) || providedIds.has(id)) continue
		const offeredBy = catalog.find(repo => listings.get(repo.url)?.plugins.some(listed => listed.id === id))
		missing.push(offeredBy ? `Needs ${id}, add ${listings.get(offeredBy.url)?.name ?? offeredBy.url} to Valenced first` : `Needs ${id}, which isn't in any added or listed repository`)
	}
	return missing
}

export function dependentsOf(id: string, installed: Map<string, unknown>) {
	const names = new Set<string>()
	for (const listing of listings.values()) {
		for (const plugin of listing.plugins) {
			if (plugin.id === id || !installed.has(plugin.id)) continue
			const need = plugin.requires?.find(entry => entry.split(' ')[0] === id)
			if (need) names.add(need.endsWith('(optional)') ? `${plugin.name} (optional)` : plugin.name)
		}
	}
	return [...names]
}
