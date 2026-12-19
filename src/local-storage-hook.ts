import { log } from './log'

type FoldChangeHandler = (path: string, value: string | null) => void

/**
 * Intercepts Obsidian's fold writes to localStorage (`<appId>-note-fold-<path>`)
 * and offers writes that bypass the interception, so syncing in the other
 * direction never echoes back.
 */
export class LocalStorageHook {
    private readonly originalSetItem = localStorage.setItem.bind(
        localStorage
    ) as typeof Storage.prototype.setItem
    private readonly originalRemoveItem = localStorage.removeItem.bind(
        localStorage
    ) as typeof Storage.prototype.removeItem
    private installed = false

    constructor(
        private readonly prefix: string,
        private readonly onChange: FoldChangeHandler
    ) {}

    install(): void {
        const setItem = this.originalSetItem
        const removeItem = this.originalRemoveItem
        this.installed = true

        localStorage.setItem = (key: string, value: string) => {
            setItem(key, value)
            if (key.startsWith(this.prefix)) {
                this.onChange(key.slice(this.prefix.length), value)
            }
        }

        localStorage.removeItem = (key: string) => {
            removeItem(key)
            if (key.startsWith(this.prefix)) {
                this.onChange(key.slice(this.prefix.length), null)
            }
        }

        log('Intercepting localStorage with prefix:', this.prefix)
    }

    uninstall(): void {
        if (!this.installed) return
        localStorage.setItem = this.originalSetItem
        localStorage.removeItem = this.originalRemoveItem
        this.installed = false
    }

    get(path: string): string | null {
        return localStorage.getItem(this.prefix + path)
    }

    /** Writes without notifying the change handler. */
    set(path: string, value: string): void {
        this.originalSetItem(this.prefix + path, value)
    }

    /** Removes without notifying the change handler. */
    remove(path: string): void {
        this.originalRemoveItem(this.prefix + path)
    }

    /** Every fold entry currently in localStorage, keyed by note path. */
    readAll(): Map<string, string> {
        const result = new Map<string, string>()
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (!key?.startsWith(this.prefix)) continue
            const value = localStorage.getItem(key)
            if (value) result.set(key.slice(this.prefix.length), value)
        }
        return result
    }
}
