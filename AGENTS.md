# Working with Agentic OS

On Windows use `.\aos.cmd` wherever these instructions say `./aos`. Use `./aos list` to find the assigned phone ID and check owner control. Prefer `./aos` from a shell. Use the equivalent MCP tools or authenticated local REST routes when those fit the client. All interfaces share state.

When the owner has control, wait for release. Leave owner-only commands to the user. After a handoff, inspect the current screen before sending input. Use `./aos inspect <id>` for labels and bounds, `--readable` for a concise view, and a screenshot for custom UI. Clicks accept full or short Android resource IDs. Use `--scroll down` for later list items and `--scroll up` for earlier ones. Address only the assigned phone. Group known steps in a JSON batch and stop to inspect unexpected results. Check the current state before retrying a failed batch because earlier actions may have succeeded.

For changes to the project, run `uv run --locked pytest -q` and `uv run --locked ruff check agentic_os tests`. Keep phone data, tokens, APKs and private captures out of the repository.

For work on the host computer related to a phone, such as a download or build, publish progress with `./aos report <id> "Task name" --detail "Current step" --percent 40`. Refresh while working and finish with `--state done` or `--state failed`. Use observed percentages only. Keep secrets, private text and raw commands out of reports. Android batches and APK installs report automatically.
