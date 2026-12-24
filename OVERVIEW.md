# Task Radar

Task Radar shows work in progress, decisions awaiting review and upcoming deadlines in the Paseo sidebar. Open the overview to see longer-term follow-ups, recent completions and the selected assistant’s native chat. The interface is in Simplified Chinese.

## How it works

The daemon reads the Wanda topics `now` and `assistant-radar` every ten seconds while subscribed, or on refresh. It combines Markdown list items with live Paseo session state. Deadlines marked `until YYYY-MM-DD HH:MM` move into the review list within 24 hours and stay there if overdue. Times use the daemon’s local time zone.

## Requirements

Use Paseo 0.22.1 or later on the daemon and client. The daemon must be able to run the local `wanda` CLI with access to both topics. No extra account or token is required. The optional assistant workspace name is saved on this device. Leave it blank to prefer a Wanda session, then a workspace named CC, Assistant or Wanda.

## Data and permissions

The only external command is local `wanda memory read --topic <topic> --json`. The radar never writes Wanda memory or task files. It sends parsed summaries, identifiers and timestamps to connected Paseo clients and does not upload them to external services. Missing or unreadable topics are marked unavailable. Messages you send through native chat follow the selected agent’s provider and tool settings.
