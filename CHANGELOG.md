# Changelog

## 1.1.0

Fold states are now only written when they actually change, and `data.json` is stored in a format where git diffs show exactly which notes' folds changed.

> [!IMPORTANT]
> Update Sync Folds on **every device** before syncing. Version 1.0.x can't read the new `data.json` format: it treats it as empty and exports its own local folds over it, which loses folds that only other devices know about.

### Changed

- **`data.json` is only written when a fold actually changes.** Obsidian re-saves fold state whenever you open or close a note, even if nothing changed. Previously each of those rewrote `data.json`, so sync services and git saw a change every time. Now a change is compared with the stored state first, and the file is left untouched if nothing differs.
- **New `data.json` format: one line per note, sorted by path.** `folds` used to be a single JSON string, so any change rewrote the whole line. It is now a JSON object with one compact line per note:

  ```json
  {
    "enableSync": true,
    "folds": {
      "Notes/a.md": {"folds":[{"from":4,"to":14}],"lines":18},
      "Notes/b.md": {"folds":[{"from":0,"to":0}],"lines":22}
    }
  }
  ```

  A git diff now shows only the notes that changed. Sorting makes the output identical on every device, and git can usually merge changes to different notes without conflicts. The file stays about as compact as before.
- **Existing data is migrated automatically.** The old string format is read on first load and rewritten once in the new format.
- **Minimum Obsidian version is now 1.5.7.** The plugin relies on `onExternalSettingsChange` to pick up synced changes, which was added in Obsidian 1.5.7.

### Fixed

- **Fold changes to several notes in quick succession could be lost.** The 150 ms debounce kept a single timer that only remembered the last note changed, so if two notes changed within 150 ms, only the second was saved. All changes are now queued and saved together.
- **An unreadable `data.json` no longer wipes synced folds.** If `data.json` can't be parsed (for example, it contains git merge conflict markers), the plugin pauses fold sync and shows a notice instead of treating the file as empty and overwriting it.
- **The plugin no longer reacts to its own writes.** When Obsidian reports `data.json` as changed but the content is what the plugin just wrote, the change is ignored.

### Performance

- Fold state is kept in memory as one JSON string per note. A change only re-encodes that note, instead of parsing and re-encoding every note's folds.
- When nothing changed, the check takes about 0.001 ms and nothing is written, down from about 10 ms plus a full file write for 10,000 notes.
- When a fold does change, processing is about 16–19x faster (0.6 ms instead of 9.8 ms for 10,000 notes, measured without the disk write).
- On load, only `localStorage` entries that differ from `data.json` are written.

### Internal

- Split the plugin into modules: `fold-store.ts` (in-memory state), `data-file.ts` (reading and writing `data.json`) and `local-storage-hook.ts` (`localStorage` interception), with `main.ts` handling the plugin lifecycle.
