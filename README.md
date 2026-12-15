# dsh-conversation-finder

A DSH plugin that adds a literal find bar to the current conversation.

## Where it lives

- A magnifier button beside the session title (in the conversation header
  actions).
- **Mod+F** on Desktop (`Ctrl+F` / `Cmd+F`). The command runs only when focus is
  inside a conversation region. Web has no default binding; assign one in
  Settings → Keyboard shortcuts if wanted.
- A find bar above the composer, shown while the find is open.
- A **Find in conversation** action in the text-selection pill after selecting
  message text.

## How it works

Type a query in the bar. Matches in the text currently rendered in the Chat
view's message and tool nodes of that conversation are highlighted, and the
current match is scrolled into view. Enter / Shift+Enter move to the next /
previous match; Esc closes the bar from any control inside it.

Matching is literal and case-insensitive, so Chinese substrings work without
word segmentation. The query is trimmed; whitespace inside it is matched
literally. At most 5000 matches are listed per search, and the counter shows a
`+` when that cap is reached.

Opening from a text selection uses the first non-empty selected line (up to 200
characters) as the query and starts at the nearest match at or after the
selection, so a repeated word does not jump back to the top of the
conversation.

The plugin only reads the page text in the active conversation. It sends
nothing anywhere and does not change the conversation or any session data.

## Limits

- Only currently rendered content inside Chat message/tool nodes is searched.
  Pending sends (a local echo or queued steering item that has no Chat node
  yet), unloaded history, folded or hidden content, action-button labels, and
  text outside those nodes (the session panel, turn navigator, and other
  conversation views) cannot be found.
- A single match cannot span two separate text nodes (for example a phrase
  split by bold text or a link); select a shorter, contiguous part.
- The query is not a regular expression.
- Whitespace is matched literally, so a query whose spaces do not match the
  rendered text (for example a soft line break inside a paragraph or repeated
  spaces) will not match.
- No navigation into matches that are not rendered; there is no deep link into
  unloaded history.
- The plugin depends on host DOM markers for placement and search
  (`data-conversation-content`, `data-conversation-session`,
  `data-chat-node-key`, `data-composer-seat`). A future DSH release may change
  them.
- The optional **Enable new file preview** setting registers Mod+F as a fixed
  shortcut. While it is on, the finder's Mod+F binding conflicts and is
  disabled; use the magnifier or the selection action, or reassign the
  shortcut in Settings → Keyboard shortcuts.

## Install

- **npm**: `dsh plugin --profile <profile> add dsh-conversation-finder`, or use
  **Plugins → Add plugin** and enter `dsh-conversation-finder`.
- **GitHub**: `dsh plugin --profile <profile> add github:weedlu/dsh-conversation-finder`.
  The package has no build step or install scripts.
- **Folder**: use **Plugins → Add plugin** with the absolute path of this
  folder, or install it with the `plugin_manager` tool (`install_bundle`,
  target = this directory).

Requires DSH 0.3.x (`engines.dsh` is `^0.3.0-rc.2`). Refresh the GUI after
installation if the magnifier does not appear immediately.
