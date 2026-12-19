import { DEFAULT_SETTINGS, SyncFoldSettings } from './settings'
import { FoldStore } from './fold-store'

export interface DataFile {
    settings: SyncFoldSettings
    /** [path, canonical JSON] pairs. */
    folds: Array<[string, string]>
}

/**
 * Parses data.json. Accepts the current format (`folds` as an object) and the
 * legacy one (`folds` as a stringified object). Throws on invalid JSON, for
 * example a file left with merge conflict markers, so callers never mistake a
 * broken file for an empty one.
 */
export function parseDataFile(raw: string | null): DataFile {
    if (raw === null || raw.trim() === '') {
        return { settings: { ...DEFAULT_SETTINGS }, folds: [] }
    }

    const data = JSON.parse(raw) as Record<string, unknown>
    let folds: unknown = data.folds
    if (typeof folds === 'string') folds = JSON.parse(folds)

    const entries: Array<[string, string]> = []
    if (typeof folds === 'object' && folds !== null) {
        for (const [path, value] of Object.entries(folds)) {
            if (typeof value === 'object' && value !== null) {
                entries.push([path, JSON.stringify(value)])
            }
        }
    }

    const settings: SyncFoldSettings = {
        enableSync:
            typeof data.enableSync === 'boolean'
                ? data.enableSync
                : DEFAULT_SETTINGS.enableSync
    }

    return { settings, folds: entries }
}

/**
 * Serializes settings and folds as JSON with one line per note:
 *
 *   {
 *     "enableSync": true,
 *     "folds": {
 *       "a.md": {"folds":[{"from":0,"to":3}],"lines":12},
 *       "b.md": {"folds":[{"from":4,"to":9}],"lines":30}
 *     }
 *   }
 *
 * Compact like the old single string, but a git diff shows exactly which
 * notes' folds changed, and separate notes merge without conflicts.
 */
export function serializeDataFile(
    settings: SyncFoldSettings,
    store: FoldStore
): string {
    const lines = store.lines()
    const folds =
        lines.length === 0 ? '{}' : `{\n    ${lines.join(',\n    ')}\n  }`
    return `{\n  "enableSync": ${settings.enableSync},\n  "folds": ${folds}\n}\n`
}
