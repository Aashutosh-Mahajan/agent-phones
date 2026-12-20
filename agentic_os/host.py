"""Native Android SDK paths, process handling and file locks. No helper daemon."""

import errno
import os
import platform
import shutil
import subprocess
import time
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Host:
    system: str
    machine: str

    @property
    def windows(self):
        return self.system == "Windows"

    @property
    def abi(self):
        return {
            "amd64": "x86_64",
            "x86_64": "x86_64",
            "aarch64": "arm64-v8a",
            "arm64": "arm64-v8a",
        }.get(self.machine.lower())

    @property
    def label(self):
        return "macOS" if self.system == "Darwin" else self.system

    @property
    def acceleration(self):
        return {
            "Windows": "WHPX",
            "Linux": "KVM",
            "Darwin": "Hypervisor.framework",
        }.get(self.system)

    @property
    def warning(self):
        if not self.abi or not self.acceleration:
            return "Unsupported host. Use x86-64 Windows/Linux or an Intel or Apple silicon Mac."
        if self.abi == "arm64-v8a" and self.system != "Darwin":
            return "Google does not officially support native ARM Windows or Linux emulator hosts. Use x86-64."
        return None

    def image(self, play_store=False):
        if not self.abi:
            return None
        variant = "google_apis_playstore" if play_store else "google_apis"
        return f"system-images;android-36;{variant};{self.abi}"

    def executable(self, name):
        if not self.windows:
            return name
        return name + (".bat" if name in {"avdmanager", "sdkmanager"} else ".exe")

    def roots(self, home, env):
        for var in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
            if env.get(var):
                yield Path(env[var]).expanduser()
        if self.windows:
            yield (
                Path(env.get("LOCALAPPDATA") or home / "AppData" / "Local")
                / "Android"
                / "Sdk"
            )
        elif self.system == "Darwin":
            yield home / "Library" / "Android" / "sdk"
            yield Path("/opt/homebrew/share/android-commandlinetools")
            yield Path("/usr/local/share/android-commandlinetools")
        else:
            yield home / "Android" / "Sdk"
            yield home / "Android" / "sdk"
            yield Path("/opt/android-sdk")
            yield Path("/usr/lib/android-sdk")

    def sdk(self, home, env, which=shutil.which):
        roots = list(self.roots(home, env))
        if env.get("ANDROID_HOME") or env.get("ANDROID_SDK_ROOT"):
            return roots[0].resolve()
        for name, parent in (
            ("emulator", "emulator"),
            ("adb", "platform-tools"),
            ("sdkmanager", "bin"),
        ):
            tool = which(self.executable(name))
            if tool:
                directory = Path(tool).resolve().parent
                if directory.name == parent:
                    if name != "sdkmanager":
                        roots.append(directory.parent)
                    elif directory.parent.parent.name == "cmdline-tools":
                        roots.append(directory.parents[2])
        for root in roots:
            if (root / "emulator" / self.executable("emulator")).is_file():
                return root.resolve()
        return next(
            (r for r in roots if (r / "cmdline-tools").is_dir()), roots[0]
        ).resolve()

    def command_tool(self, sdk, name):
        tool = self.executable(name)
        base = sdk / "cmdline-tools"
        latest = base / "latest" / "bin" / tool
        if latest.is_file():
            return latest
        versions = [
            p
            for p in base.glob("*/bin/" + tool)
            if all(part.isdigit() for part in p.parent.parent.name.split("."))
        ]
        if versions:
            return max(
                versions, key=lambda p: tuple(map(int, p.parent.parent.name.split(".")))
            )
        for path in (base / "bin" / tool, sdk / "tools" / "bin" / tool):
            if path.is_file():
                return path
        return latest


def detect():
    system = platform.system()
    machine = platform.machine()
    if system == "Windows":
        machine = (
            os.getenv("PROCESSOR_ARCHITEW6432")
            or os.getenv("PROCESSOR_ARCHITECTURE")
            or machine
        )
    elif system == "Darwin" and machine == "x86_64":
        # A Python interpreter running under Rosetta reports the translated CPU.
        try:
            if (
                subprocess.check_output(
                    ["/usr/sbin/sysctl", "-n", "hw.optional.arm64"],
                    stderr=subprocess.DEVNULL,
                    timeout=2,
                ).strip()
                == b"1"
            ):
                machine = "arm64"
        except (OSError, subprocess.SubprocessError):
            pass
    return Host(system, machine)


HOST = detect()


def sdk_command(args):
    """Preserve spaces and package semicolons when cmd.exe parses Android's .bat files."""
    if os.name != "nt" or not str(args[0]).lower().endswith(".bat"):
        return args
    # Only sdkmanager/avdmanager use the shell. Never pass adb input through it.
    cmd = Path(os.environ["SystemRoot"]) / "System32" / "cmd.exe"
    if any(any(c in str(arg) for c in '"\r\n%') for arg in args):
        raise ValueError("Use a Windows SDK path without percent signs or quotes.")
    quoted = " ".join(f'"{arg}"' for arg in args)
    return f'"{cmd}" /d /v:off /s /c "{quoted}"'


@contextmanager
def lock(path):
    """Exclusive per-file lock, also shared by concurrent CLI and server processes."""
    with path.open("a+b") as file:
        if os.name == "nt":
            import msvcrt

            file.seek(0)
            while True:
                try:
                    msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError as exc:
                    if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                        raise
                    time.sleep(0.05)
            try:
                yield
            finally:
                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(file, fcntl.LOCK_EX)
            yield


def emulator_process(pid, avd, run):
    """Only a startup hint. ADB still verifies the exact AVD before any action."""
    if HOST.system == "Linux":
        try:
            return avd.encode() in Path(f"/proc/{int(pid)}/cmdline").read_bytes().split(
                b"\0"
            )
        except OSError:
            return False
    if HOST.windows:
        import csv

        tasklist = Path(os.environ["SystemRoot"]) / "System32" / "tasklist.exe"
        output = run(
            str(tasklist), "/FI", f"PID eq {int(pid)}", "/FO", "CSV", "/NH", timeout=3
        )
        for row in csv.reader(output.splitlines()):
            if len(row) > 1 and row[1] == str(pid):
                name = row[0].lower()
                return name == "emulator.exe" or name.startswith("qemu-system-")
        return False
    return avd in run("ps", "-p", str(pid), "-o", "command=")


def background_options():
    if os.name == "nt":
        return {
            "creationflags": subprocess.CREATE_NO_WINDOW
            | subprocess.CREATE_NEW_PROCESS_GROUP
        }
    return {"start_new_session": True}
