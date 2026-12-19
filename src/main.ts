import { Notice, Plugin, normalizePath } from 'obsidian'
import { DEFAULT_SETTINGS, SyncFoldSettings } from './settings'
import { FoldStore, canonicalize } from './fold-store'
import { parseDataFile, serializeDataFile } from './data-file'
import { LocalStorageHook } from './local-storage-hook'
import { log } from './log'

const FLUSH_DELAY_MS = 150

export default class SyncFolds extends Plugin {
    settings: SyncFoldSettings = { ...DEFAULT_SETTINGS }
    private store = new FoldStore()
    private hook: LocalStorageHook | null = null
    /** Fold changes waiting for the next flush; null means removed. */
    private pending = new Map<string, string | null>()
    private flushTimer: number | null = null
    private writeChain: Promise<void> = Promise.resolve()
    /** data.json exactly as this plugin last read or wrote it. */
    private lastContent: string | null = null

    async onload() {
        const raw = await this.readDataFile()
        let data
        try {
            data = parseDataFile(raw)
        } catch (e) {
            // Never treat an unreadable file (e.g. merge conflict) as empty:
            // exporting over it would discard the other device's folds.
            console.error('[SyncFolds] Could not parse data.json:', e)
            new Notice('Sync folds: data.json is invalid, fold sync is paused')
            return
        }

        this.settings = data.settings
        this.lastContent = raw
        log('Plugin loaded with settings:', this.settings)

        if (!this.settings.enableSync) {
            log('Sync disabled, skipping initialization')
            return
        }

        for (const [path, json] of data.folds) this.store.set(path, json)

        this.hook = new LocalStorageHook(
            `${this.app.appId}-note-fold-`,
            (path, value) => this.queueChange(path, value)
        )
        this.hook.install()

        if (this.store.size > 0) {
            this.importFoldsToStorage()
        } else {
            this.exportFoldsFromStorage()
        }
        // Writes only if the content differs: a first export, or a one-time
        // migration from the old single-string format.
        await this.persist()

        this.addCommand({
            id: 'export-fold-states',
            name: 'Export folds from local storage',
            callback: async () => {
                this.exportFoldsFromStorage()
                await this.persist()
                new Notice('Fold states saved to settings')
            }
        })

        this.addCommand({
            id: 'import-fold-states',
            name: 'Import folds into local storage',
            callback: () => {
                this.importFoldsToStorage()
                new Notice('Fold states applied from settings')
            }
        })

        log('Plugin initialization complete')
    }

    onunload() {
        log('Plugin unloading')
        this.hook?.uninstall()
        if (this.flushTimer !== null) {
            window.clearTimeout(this.flushTimer)
            void this.flush()
        }
    }

    public async onExternalSettingsChange(): Promise<void> {
        if (!this.hook) return

        const raw = await this.readDataFile()
        if (raw === null || raw === this.lastContent) {
            log('data.json unchanged, ignoring change event')
            return
        }

        let data
        try {
            data = parseDataFile(raw)
        } catch (e) {
            console.error('[SyncFolds] Ignoring invalid external data.json:', e)
            return
        }

        log('data.json changed externally: syncing with localStorage')
        this.lastContent = raw
        this.settings = data.settings

        const incoming = new Map(data.folds)
        let removed = 0
        let updated = 0

        for (const path of this.store.paths()) {
            if (!incoming.has(path)) {
                this.store.delete(path)
                this.hook.remove(path)
                removed++
            }
        }

        for (const [path, json] of incoming) {
            if (this.store.set(path, json)) {
                this.hook.set(path, json)
                updated++
            }
        }

        log(`localStorage sync complete: ${updated} updated, ${removed} removed`)
    }

    private get dataPath(): string {
        return normalizePath(`${this.manifest.dir ?? ''}/data.json`)
    }

    private async readDataFile(): Promise<string | null> {
        const adapter = this.app.vault.adapter
        if (!(await adapter.exists(this.dataPath))) return null
        return adapter.read(this.dataPath)
    }

    /**
     * Writes data.json, unless its content would be identical to what is
     * already on disk. Writes are serialized so they never interleave.
     */
    private persist(): Promise<void> {
        this.writeChain = this.writeChain
            .then(async () => {
                const content = serializeDataFile(this.settings, this.store)
                if (content === this.lastContent) {
                    log('Fold states unchanged, skipping write')
                    return
                }
                this.lastContent = content
                await this.app.vault.adapter.write(this.dataPath, content)
                log('Saved', this.store.size, 'fold states')
            })
            .catch((e) => console.error('[SyncFolds] Failed to save folds:', e))
        return this.writeChain
    }

    private queueChange(path: string, value: string | null): void {
        this.pending.set(path, value)
        if (this.flushTimer !== null) window.clearTimeout(this.flushTimer)
        this.flushTimer = window.setTimeout(() => void this.flush(), FLUSH_DELAY_MS)
    }

    /** Applies queued changes and writes once if any fold actually changed. */
    private async flush(): Promise<void> {
        this.flushTimer = null
        const batch = this.pending
        this.pending = new Map()

        let changed = false
        for (const [path, value] of batch) {
            if (value === null) {
                changed = this.store.delete(path) || changed
                continue
            }
            const json = canonicalize(value)
            if (json === null) {
                console.error('[SyncFolds] Ignoring invalid fold data for', path)
                continue
            }
            changed = this.store.set(path, json) || changed
        }

        if (changed) await this.persist()
        else log('No fold changes in batch of', batch.size)
    }

    /** Makes the store match localStorage. */
    private exportFoldsFromStorage(): void {
        if (!this.hook) return
        const local = this.hook.readAll()

        for (const path of this.store.paths()) {
            if (!local.has(path)) this.store.delete(path)
        }
        for (const [path, value] of local) {
            const json = canonicalize(value)
            if (json !== null) this.store.set(path, json)
        }
        log('Exported', this.store.size, 'fold states from localStorage')
    }

    /** Writes stored folds to localStorage, skipping keys already up to date. */
    private importFoldsToStorage(): void {
        if (!this.hook) return
        let written = 0
        for (const path of this.store.paths()) {
            const json = this.store.get(path) as string
            if (this.hook.get(path) !== json) {
                this.hook.set(path, json)
                written++
            }
        }
        log(`Imported folds: ${written} of ${this.store.size} needed writing`)
    }
}
