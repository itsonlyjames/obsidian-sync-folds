/**
 * In-memory fold state: the source of truth while the plugin runs.
 *
 * Each note's state is held as its canonical JSON string, so detecting a
 * change is a single string compare, and serializing only re-encodes the
 * notes that changed: everything else reuses its cached line.
 */
interface Entry {
    json: string
    line: string
}

export class FoldStore {
    private entries = new Map<string, Entry>()
    /** Paths in output order; rebuilt only when a path is added or removed. */
    private order: string[] | null = null

    get size(): number {
        return this.entries.size
    }

    get(path: string): string | undefined {
        return this.entries.get(path)?.json
    }

    paths(): string[] {
        return Array.from(this.entries.keys())
    }

    /** Stores a note's canonical JSON. Returns false when nothing changed. */
    set(path: string, json: string): boolean {
        const prev = this.entries.get(path)
        if (prev?.json === json) return false
        if (!prev) this.order = null
        this.entries.set(path, { json, line: `${JSON.stringify(path)}: ${json}` })
        return true
    }

    /** Returns false when the path was not stored. */
    delete(path: string): boolean {
        if (!this.entries.delete(path)) return false
        this.order = null
        return true
    }

    /**
     * One `"path": {...}` line per note, sorted by path so the output is the
     * same on every device and git diffs touch only the notes that changed.
     * Plain code-unit sort, not localeCompare, which varies by locale.
     */
    lines(): string[] {
        if (!this.order) this.order = Array.from(this.entries.keys()).sort()
        return this.order.map((path) => (this.entries.get(path) as Entry).line)
    }
}

/** Normalizes a raw fold value, or returns null if it is not valid JSON. */
export function canonicalize(raw: string): string | null {
    try {
        const value: unknown = JSON.parse(raw)
        if (typeof value !== 'object' || value === null) return null
        return JSON.stringify(value)
    } catch {
        return null
    }
}
