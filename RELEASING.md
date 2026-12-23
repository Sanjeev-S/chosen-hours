# Releasing Chosen Hours

Keep the plugin ID, note folder, stored link keys and existing block type IDs stable. Use patch versions for fixes, minor versions for additions and a major version for incompatible formats. Never reuse a published release tag.

1. Update the numeric version in the root manifest and package file. Add its minimum supported Obsidian version to `versions.json`. Raise the minimum when using newer APIs.
2. Run `npm test` from a clean checkout. Verify fresh-vault creation and a backed-up copy of prior data. The tests cover synthetic legacy fixtures, missing sources, Undo, picker state, focus counts, recurrence, and quarter and year boundaries.
3. In a disposable Obsidian vault, open each view. Add a goal and pick a step. Carry it twice, complete and undo it, then reopen the app. Check keyboard shortcuts, links, day boundaries and duplicate names. Check desktop and mobile before making platform support claims. Keep personal vaults out of release artifacts.
4. Commit only the reviewed source, tests, manifest, compatibility file, license and documentation. Publish a GitHub release at that commit with a tag exactly matching the manifest version, without a leading v. Attach the three individual files in `dist/`. Verify the uploaded files against the tested build.
5. [Submit the initial release](https://docs.obsidian.md/plugins/releasing/submit-plugin) through Obsidian Community. Resolve review findings. Subsequent updates use matching versioned GitHub releases. Users [check for updates in Obsidian](https://obsidian.md/help/community-plugins).

Any future migration must preserve unknown fields, reject unsupported newer versions, document recovery, and be tested on a copy before release. Back up Markdown and plugin data as a matched set. Restore both together for a local rollback. For a public regression, ship a higher patch version with a compatible fix.
