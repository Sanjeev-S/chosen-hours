# Chosen Hours

**Plan your week. Live deliberately.**

Chosen Hours is a weekly planner for Obsidian. Pick a few steps from your quarterly goals, give them time on a seven-day calendar, and track the focus sessions you actually finished.

Say you want to **publish a portfolio** this quarter. Pick **Choose six prints** for next week, reserve Tuesday morning, and check it off when you finish. Even if you carry it forward twice, the original step in your quarter gets checked. The other weekly copies stay as you left them.

## Try it

This is an early release. Start in a new test vault and back up your work before trying it in an existing vault.

1. In **Settings → Community plugins → Browse**, install and enable **BRAT**. In BRAT, choose **Add beta plugin**, enter `Sanjeev-S/chosen-hours` and select the version you want. **Latest** can include prereleases. A public installation needs no token.
2. Enable **Chosen Hours** in **Settings → Community plugins**. Click the calendar icon or run **Chosen Hours: Open this week** in the command palette.
3. For manual updates, turn off BRAT's startup updates. Save edits, then run **BRAT: Plugins: Choose a single plugin version to update** and choose Chosen Hours. An update can reload the planner. Check the installed version before adding an existing installation to BRAT to avoid downgrading it.

For a manual installation without BRAT, download `main.js`, `manifest.json` and `styles.css` from the [latest stable release](https://github.com/Sanjeev-S/chosen-hours/releases/latest). Place them in `.obsidian/plugins/chosen-hours/` under the vault folder. Reload Obsidian and enable Chosen Hours.

## Phones and other computers

Choose one way to manage the plugin on each device. If you use [Obsidian Sync](https://obsidian.md/help/sync/settings) for plugins, update on one primary device. In the same vault on each device, check **Settings → Sync → Vault configuration sync**. **Installed community plugin list** and **Active community plugin list** cover all community plugins in the vault. Only enable them if you want to share those plugins and settings. Let the primary device finish syncing first. On each receiving device wait for the download, restart Obsidian and verify the installed version.

If plugin sync is off, install through BRAT on each device separately. Syncing only Markdown carries goals, weekly tasks and focus counts. Time blocks and the links used for automatic quarter completion also need the plugin's private `data.json`. Avoid simultaneous edits. Mobile behavior has not been independently tested for this release.

## Four views

| View | How to use it |
| --- | --- |
| **Tasks** | Add a category, then use its **+** for tasks. **Other** catches the rest. Check things off and enter daily Work and Study counts. |
| **Time blocks** | Place a focus session, break, deep rest or general block on any day. Schedule a task or an entire category. Set recurring defaults and skip a single occurrence when plans change. |
| **Plan next week** | Pick steps into their goal’s group. Pick a goal with no steps directly into Career, Self or Relationship. Carry open tasks individually, by group, or all at once. Unpick removes the selected copy and keeps the source. |
| **Quarter** | Set goals and optional steps for Career, Self and Relationship. Completed items stay in the note. Use **Show completed** to see them. |

Click a link to open it. Click plain text or the blank space beside a link to edit the task. On a link-only row, Tab past the links and press **Enter** or **Space**. Select text and press **Cmd/Ctrl+K** to add a web link. Click outside to cancel an inline edit. Press **Enter** when adding tasks to keep adding. Use **Undo** or **Cmd/Ctrl+Z** outside a text field to undo recent actions in this view.

Click the date, choose **All weeks** or run **Browse all weeks**. The newest dates are at the top, with the selected week in focus. Move with the arrows, **Page Up/Down** or **Home/End**. Press **Enter** or **Space** to open a week, or **Escape** to return. To jump anywhere, enter a date and press **Go** or **Enter**. Browsing an empty week creates no note.

**Completing a goal.** In **Quarter**, click the flag beside the goal title, or tab to it and press **Enter** or **Space**. The title edits the goal. If steps remain, choose **Complete anyway** to preserve their checkmarks as they are, or choose **Keep open** or press **Escape** to cancel. The count includes hidden steps. Checking the last step leaves the goal open. Use **Undo** immediately, or choose **Show completed** and activate the checkmark beside a goal to reopen it.

In **Quarter**, click a goal, choose **Remove**, review the step count and confirm **Remove goal**. This hides the whole goal from the board and picker. Its title gets a **Removed** label and a `%%lw-removed%%` marker in the original note. Its vision, nested steps and weekly links stay in place. Checking an existing linked weekly copy can still complete that step. Use **Undo** immediately or **Removed goals → Restore** later, even after reopening. Restore keeps any later checkmarks. A removed goal reserves its name in that area.

**Picking a whole goal.** A goal with no steps has a **Pick** button next to its name. For example, picking “Join a pottery class” under Self adds a weekly task under Self. Picking leaves the goal open. **+ Add step** still works. If a goal has steps, even completed ones, pick an open step or add another. If you add steps after picking the whole goal, its existing copy can still be unpicked. Checking that copy completes only the weekly task and prompts you to review the goal.

To put a launcher in another note, add a fenced code block with the language `chosen-hours` containing `today`, `all`, or a date like `2026-12-21`.

## Your notes and privacy

- Weekly tasks and counts live in `Chosen Hours/Weeks/YYYY-Www.md`. Goals live in `Chosen Hours/Quarters/YYYY-Qn.md`. The plugin uses Monday-based ISO weeks and calendar quarters. Opening the planner in a fresh vault leaves the notes untouched until you edit or explicitly open a source note.
- Reserve those folders for planner notes. Keep the Focus table, the three quarter headings and the hidden goal, step and pick markers intact. Moving source notes or removing markers can break the connection.
- Time blocks, recurrence rules and links between copies are stored in the plugin's `data.json` in your vault configuration. It can contain task text. Back up and sync this file with your notes. Keep it private.
- Checking a linked weekly copy **in the planner** checks the exact original quarter step or standalone goal if available. Missing or ambiguous links leave the weekly check local and show a warning. Unchecking stays local. Editing a checkbox directly in Markdown never triggers a write to another note.
- No account, payment, telemetry, external calendar or network service is required. Opening a web link you added uses your browser.

## Updates and recovery

Back up both the notes and the plugin folder together. For manual updates disable the plugin, replace only the three release files, then re-enable it. Keep `data.json`. For rollback disable the plugin and restore the matching backup, saving any newer work separately first. A multi-note edit cannot be atomic across devices. Avoid concurrent edits and check any conflict warning before retrying. Undo history lasts only while the view is open.

Direct goal picks require 0.9.0 or later on each device that edits them. Older versions cannot interpret the hidden goal marker or complete a linked goal. Existing step picks keep their original format. Opening the new version does not migrate any notes.

## Development

Use Node.js 22 or newer. No dependency installation is required.

```sh
npm test
npm run build
```

The build writes the three release files into `dist/`. Tests run against a simulated Obsidian environment with fictional notes. They do not verify real app rendering, mobile support, or sync behavior. For release checks see [Releasing](RELEASING.md).

[Report an issue](https://github.com/Sanjeev-S/chosen-hours/issues) with steps and sample data. Please keep personal notes and settings out of reports.

## License

[MIT](LICENSE)
