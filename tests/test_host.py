import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from agentic_os import host
from agentic_os import phones as ph


@pytest.mark.parametrize(
    "system,machine,abi,accel,root",
    [
        ("Windows", "AMD64", "x86_64", "WHPX", "AppData/Local/Android/Sdk"),
        ("Linux", "x86_64", "x86_64", "KVM", "Android/Sdk"),
        ("Darwin", "arm64", "arm64-v8a", "Hypervisor.framework", "Library/Android/sdk"),
        ("Darwin", "x86_64", "x86_64", "Hypervisor.framework", "Library/Android/sdk"),
    ],
)
def test_host_defaults(system, machine, abi, accel, root, tmp_path):
    h = host.Host(system, machine)
    assert h.warning is None
    assert h.image() == f"system-images;android-36;google_apis;{abi}"
    assert h.image(True) == f"system-images;android-36;google_apis_playstore;{abi}"
    assert h.acceleration == accel
    assert next(h.roots(tmp_path, {})) == tmp_path / root


def test_detect_native_cpu(monkeypatch):
    monkeypatch.setattr(host.platform, "system", lambda: "Windows")
    monkeypatch.setattr(host.platform, "machine", lambda: "x86")
    monkeypatch.setenv("PROCESSOR_ARCHITEW6432", "AMD64")
    assert host.detect().abi == "x86_64"
    monkeypatch.setattr(host.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(host.platform, "machine", lambda: "x86_64")
    monkeypatch.setattr(subprocess, "check_output", lambda *a, **kw: b"1\n")
    assert host.detect().abi == "arm64-v8a"


@pytest.mark.parametrize(
    "system,machine", [("Windows", "ARM64"), ("Linux", "aarch64"), ("Linux", "riscv64")]
)
def test_unsupported_host_avoids_download(monkeypatch, system, machine):
    monkeypatch.setattr(ph, "HOST", host.Host(system, machine))
    with pytest.raises(ph.Error, match="x86-64"):
        ph.setup()


def touch(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.touch()
    return path


def test_windows_tools_and_priority(tmp_path):
    h = host.Host("Windows", "AMD64")
    local = tmp_path / "Local User"
    root = local / "Android/Sdk"
    touch(root / "emulator/emulator.exe")
    assert h.sdk(tmp_path, {"LOCALAPPDATA": str(local)}, lambda _: None) == root
    custom = tmp_path / "Custom SDK"
    env = {"ANDROID_HOME": str(custom), "ANDROID_SDK_ROOT": str(root)}
    assert h.sdk(tmp_path, env) == custom
    assert h.executable("adb") == "adb.exe"
    assert h.executable("emulator") == "emulator.exe"
    assert h.executable("sdkmanager") == "sdkmanager.bat"
    tools = root / "cmdline-tools"
    touch(tools / "9.0/bin/avdmanager.bat")
    current = touch(tools / "12.0/bin/avdmanager.bat")
    assert h.command_tool(root, "avdmanager") == current
    latest = touch(tools / "latest/bin/avdmanager.bat")
    assert h.command_tool(root, "avdmanager") == latest


def test_path_only_sdk(tmp_path, monkeypatch):
    h = host.Host("Linux", "x86_64")
    monkeypatch.setattr(host.Host, "roots", lambda *_: iter([tmp_path / "empty"]))
    root = tmp_path / "custom"
    tool = touch(root / "cmdline-tools/latest/bin/sdkmanager")
    assert h.sdk(tmp_path, {}, {"sdkmanager": str(tool)}.get) == root


def test_setup_only_installs_missing_packages(tmp_path, monkeypatch):
    sdk = tmp_path / "Test SDK"
    monkeypatch.setattr(ph, "SDK", sdk)
    monkeypatch.setattr(ph, "HOST", host.Host("Windows", "AMD64"))
    image = ph.HOST.image(True)
    monkeypatch.setattr(ph, "PLAY_IMAGE", image)
    for key, name in [
        ("ADB", "adb.exe"),
        ("EMU", "emulator.exe"),
        ("MANAGER", "avdmanager.bat"),
        ("SDKMANAGER", "sdkmanager.bat"),
    ]:
        monkeypatch.setattr(ph, key, str(touch(sdk / name)))
    Path(ph.EMU).unlink()
    calls = []

    def install(args, **kwargs):
        calls.append(args)
        assert kwargs["env"]["ANDROID_HOME"] == str(sdk)
        touch(Path(ph.EMU))
        touch(sdk.joinpath(*image.split(";"), "system.img"))
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(ph.subprocess, "run", install)
    monkeypatch.setattr(ph, "doctor", dict)
    ph.setup(play_store=True)
    ph.setup(play_store=True)
    assert calls == [
        host.sdk_command([ph.SDKMANAGER, f"--sdk_root={sdk}", "emulator", image])
    ]


def test_windows_device_names_and_pid(monkeypatch, tmp_path):
    h = host.Host("Windows", "AMD64")
    monkeypatch.setattr(ph, "HOST", h)
    for name in ("con", "aux", "lpt1", "com9"):
        with pytest.raises(ph.Error, match="reserved"):
            ph.folder(name)
    monkeypatch.setattr(host, "HOST", h)
    monkeypatch.setenv("SystemRoot", str(tmp_path))

    def tasks(*args, **kwargs):
        assert args[0].endswith("tasklist.exe")
        return '"qemu-system-x86_64.exe","423","Console","1","4,320 K"'

    assert host.emulator_process(423, "demo", tasks)
    assert not host.emulator_process(234, "demo", tasks)
    assert not host.emulator_process(423, "demo", lambda *a, **kw: '"other.exe","423"')


def test_lock_across_processes(tmp_path):
    path = tmp_path / "phone.lock"
    code = """
from agentic_os.host import lock
from pathlib import Path
import sys
print('ready',flush=True)
with lock(Path(sys.argv[1])):
    print('acquired')
"""
    with host.lock(path):
        proc = subprocess.Popen(
            [sys.executable, "-c", code, str(path)], stdout=subprocess.PIPE, text=True
        )
        assert proc.stdout.readline().strip() == "ready"
        with pytest.raises(subprocess.TimeoutExpired):
            proc.wait(timeout=0.2)
    assert proc.communicate(timeout=10)[0].strip() == "acquired"
    assert proc.returncode == 0


def test_native_process_options():
    options = host.background_options()
    if os.name == "nt":
        assert options["creationflags"] & subprocess.CREATE_NO_WINDOW
        assert options["creationflags"] & subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        assert options == {"start_new_session": True}


def test_native_sdk_tool_with_spaces(tmp_path):
    sdk = tmp_path / "Android SDK"
    tool = touch(sdk / host.HOST.executable("sdkmanager"))
    if os.name == "nt":
        tool.write_text("@echo off\necho %~1\necho %~2\n")
    else:
        tool.write_text('#!/bin/sh\nprintf "%s\\n" "$1" "$2"\n')
        tool.chmod(0o700)
    args = [f"--sdk_root={sdk}", "system-images;android-36;google_apis;x86_64"]
    assert ph.run(str(tool), *args).splitlines() == args
