from typing import Literal

from mcp.server.fastmcp import FastMCP, Image

from . import actions as act
from . import phones as ph

server = FastMCP(
    "Agentic OS",
    instructions="Use the assigned phone ID. Inspect before acting. If the owner has control, wait for them to release it.",
)


@server.tool()
def list_phones() -> list[dict]:
    """List managed Android phones, agent labels, state and owner control."""
    return [ph.status(n) for n in ph.names()]


@server.tool()
def phone_power(phone: str, action: Literal["start", "stop"]) -> dict:
    """Boot or cleanly stop a persistent phone."""
    return ph.start(phone) if action == "start" else ph.stop(phone)


@server.tool()
def inspect_screen(phone: str) -> dict:
    """Read labels, bounds and clickable elements on a phone."""
    return act.execute(phone, [act.Inspect(op="inspect")])["results"][0]


@server.tool()
def run_batch(phone: str, steps: act.Batch) -> dict:
    """Run ordered Android actions, stopping on first error. Click by exact text, description, full or short resource ID. Set scroll to down or up to search beyond the visible screen."""
    return act.execute(phone, steps)


@server.tool()
def screenshot(phone: str) -> Image:
    """Capture a full resolution PNG."""
    return Image(data=act.screenshot(phone), format="png")


@server.tool()
def list_apps(phone: str) -> list[str]:
    """List launchable app packages for the open action."""
    return act.packages(phone)


@server.tool()
def install_apk(phone: str, path: str) -> dict:
    """Install an APK from a local path on the host."""
    return act.install(phone, path)


@server.tool()
def logcat(phone: str, lines: int = 100) -> str:
    """Read recent Android log lines for debugging."""
    return act.logs(phone, lines)
