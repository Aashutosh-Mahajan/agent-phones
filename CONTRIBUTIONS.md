# Contributing to Agent Phones

A reproducible bug report, a clearer example or a small fix is a good first contribution. Browse the [open issues](https://github.com/TAGISWILD/agent-phones/issues) or start with a [good first issue](https://github.com/TAGISWILD/agent-phones/labels/good%20first%20issue). If you plan a larger change, describe your approach on the issue so others can coordinate with you.

## Set up a fork

Fork [TAGISWILD/agent-phones](https://github.com/TAGISWILD/agent-phones/fork) on GitHub. Install Git and [uv](https://docs.astral.sh/uv/), then replace YOUR-USERNAME with your GitHub handle.

```sh
git clone https://github.com/YOUR-USERNAME/agent-phones.git
cd agent-phones
git remote add upstream https://github.com/TAGISWILD/agent-phones.git
git switch -c fix/describe-the-change
uv sync --locked
```

## Make and test your change

Keep the change focused. For a bug fix, add a test that reproduces the failure and verify that it passes with the fix. Update the examples or README when behavior changes.

```sh
uv run --locked pytest -q
uv run --locked ruff check agentic_os tests
```

The automated tests use simulated Android responses. You can run them without an emulator. For device testing, follow [First run](README.md#first-run) with a dedicated test phone. Use `./aos` on macOS and Linux or `.\aos.cmd` on Windows. Check ownership with `aos list` using the appropriate launcher. Wait for the owner to release control before sending input.

Keep tokens, account details, private screenshots, phone state and APKs out of commits and issue reports. Use synthetic data in test fixtures. Report security vulnerabilities privately to the maintainer.

## Open a pull request

Review your changes with `git status` and `git diff`. Stage the files you intend to contribute, then run these commands on your branch.

```sh
git diff --cached
git commit -m "Describe the change"
git push -u origin HEAD
```

[Open a pull request](https://github.com/TAGISWILD/agent-phones/compare) from your fork to `TAGISWILD/agent-phones:main`. Describe the problem, the change and the checks you ran. Include the host OS and Android version for device-specific results. Use `Fixes #123` when the PR fully resolves an issue.

The platform checks cover Windows, Linux and macOS. A maintainer may need to approve the first workflow run from a fork. Push follow-up commits to the same branch so the review stays in one place.
