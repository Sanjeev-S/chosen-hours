# Chosen Hours

**Plan your week. Live deliberately.**

Chosen Hours is a weekly planner for Obsidian. Pick a few steps from your quarterly goals, give them time on a seven-day calendar, and track the focus sessions you actually finished.

Say you want to **publish a portfolio** this quarter. Pick **Choose six prints** for next week, reserve Tuesday morning, and check it off when you finish. Even if you carry it forward twice, the original step in your quarter gets checked. The other weekly copies stay as you left them.

## Try it

This is an early release. Start in a new test vault and back up your work before trying it in an existing vault.

1. From the [latest release](https://github.com/Sanjeev-S/chosen-hours/releases/latest), download `main.js`, `manifest.json` and `styles.css`.
2. Put those three files in `.obsidian/plugins/chosen-hours/` under the vault folder. Reload Obsidian and enable **Chosen Hours** in **Settings → Community plugins**.
3. Click the calendar-range ribbon icon or run **Chosen Hours: Open this week** in the command palette. Click the date or use **Browse all weeks** to jump between weeks.

## Four views

| View | How to use it |
| --- | --- |
| **Tasks** | Add a category, then use its **+** for tasks. **Other** catches the rest. Check things off and enter daily Work and Study counts. |
| **Time blocks** | Place a focus session, break, deep rest or general block on any day. Schedule a task or an entire category. Set recurring defaults and skip a single occurrence when plans change. |
| **Plan next week** | Pick remaining quarter steps directly into their goal’s group. Carry open tasks individually, by group, or all at once. Unpick removes the selected copy and keeps the source. |
| **Quarter** | Set goals and optional steps for Career, Self and Relationship. Completed items stay in the note. Use **Show completed** to see them. |

Click task wording to edit. Select text and press **Cmd/Ctrl+K** to add a web link. **Cmd/Ctrl+click** opens a link. Click outside to cancel an inline edit. Press **Enter** when adding tasks to keep adding. Use **Undo** or **Cmd/Ctrl+Z** outside a text field to undo recent actions in this view.

To put a launcher in another note, add a fenced code block with the language `chosen-hours` containing `today`, `all`, or a date like `2026-12-21`.

## Your notes and privacy

- Weekly tasks and counts live in `Chosen Hours/Weeks/YYYY-Www.md`. Goals live in `Chosen Hours/Quarters/YYYY-Qn.md`. The plugin uses Monday-based ISO weeks and calendar quarters. Opening the planner in a fresh vault leaves the notes untouched until you edit or explicitly open a source note.
- Reserve those folders for planner notes. Keep the Focus table, the three quarter headings and the hidden step and pick markers intact. Moving source notes or removing markers can break the connection.
- Time blocks, recurrence rules and links between copies are stored in the plugin's `data.json` in your vault configuration. It can contain task text. Back up and sync this file with your notes. Keep it private.
- Checking a linked weekly copy **in the planner** checks the exact original quarter step if available. Missing or ambiguous links leave the weekly check local and show a warning. Unchecking stays local. Editing a checkbox directly in Markdown never triggers a write to another note.
- No account, payment, telemetry, external calendar or network service is required. Opening a web link you added uses your browser.

## Updates and recovery

Back up both the notes and the plugin folder together. For manual updates disable the plugin, replace only the three release files, then re-enable it. Keep `data.json`. For rollback disable the plugin and restore the matching backup, saving any newer work separately first. A multi-note edit cannot be atomic across devices. Avoid concurrent edits and check any conflict warning before retrying. Undo history lasts only while the view is open.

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
