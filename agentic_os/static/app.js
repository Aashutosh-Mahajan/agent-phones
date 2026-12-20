"use strict";
const $ = (id) => document.getElementById(id);
const modal = document.querySelector("dialog");
const token = document.querySelector("meta[name=session]").content;
const icon = (id) =>
  '<svg aria-hidden="true"><use href="/static/icons.svg#' + id + '"/></svg>';
document
  .querySelectorAll("[data-icon]")
  .forEach((b) => (b.outerHTML = icon(b.dataset.icon)));
document
  .querySelectorAll("[title]")
  .forEach((b) => b.setAttribute("aria-label", b.title));
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
let current = localStorage.getItem("phone"),
  device,
  lastFeed = "",
  lastList = "",
  toastTimer,
  frame,
  platform = "macOS",
  frameTag = "",
  idleFrames = 0,
  revision = 0,
  requestId = 0;
let gesture = null,
  uploadingTo = null;
function notify(message) {
  clearTimeout(toastTimer);
  $("toast").hidden = false;
  $("toast").textContent = message;
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3400);
}
function showError(e) {
  if (modal.open) $("error").textContent = e.message;
  else notify(e.message);
}
async function api(path = "", body, format = "json") {
  const opts = { headers: { Authorization: "Bearer " + token } };
  if (format === "preview" && frameTag)
    opts.headers["If-None-Match"] = frameTag;
  if (body !== undefined) {
    opts.method = "POST";
    if (body instanceof FormData) opts.body = body;
    else {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
  }
  const r = await fetch("/api/phones" + path, opts);
  if (format === "preview" && r.status === 304) return null;
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(
      data.error ||
        data.detail?.[0]?.msg ||
        (r.status === 401
          ? "Session expired. Reload this page."
          : "Request failed (" + r.status + ")"),
    );
  }
  if (format === "preview")
    return { tag: r.headers.get("ETag"), blob: await r.blob() };
  return format === "blob" ? r.blob() : r.json();
}
function here(route) {
  return "/" + current + "/" + route;
}
function select(name) {
  showProgress([]);
  current = name;
  localStorage.setItem("phone", current);
  modal.close();
  device = null;
  lastFeed = "";
  $("feed").replaceChildren();
  $("nodes").replaceChildren();
  $("screen").hidden = true;
  $("screen").removeAttribute("src");
  $("activity").click();
  revision++;
  sync();
}
function render(phones) {
  const list = JSON.stringify([current, phones]);
  if (lastList === list) return;
  lastList = list;
  $("list").replaceChildren();
  $("count").textContent = phones.length;
  for (const p of phones) {
    const button = document.createElement("button");
    button.className =
      "phone " + p.state + (p.name === current ? " selected" : "");
    button.innerHTML =
      '<div class="mini"></div><div><strong>' +
      esc(cap(p.name)) +
      "</strong><small>" +
      esc(p.agent) +
      "</small></div><i></i>";
    button.title = cap(p.state);
    button.onclick = () => select(p.name);
    $("list").append(button);
  }
  const p = device;
  if (!p?.owner) $("nodes").replaceChildren();
  if (!p || p.state !== "online") document.body.classList.remove("focus");
  $("device").hidden = !p;
  $("empty").hidden = !!p;
  $("power").hidden = !p;
  $("status").hidden = !p;
  $("take").disabled = !p;
  if (!p) {
    $("title").textContent = "Phones";
    $("spec").textContent =
      $("access").textContent =
      $("hint").textContent =
        "";
    $("who").textContent = "No phone selected";
    $("avatar").innerHTML = icon("bot");
    $("feed").replaceChildren();
    $("refresh").disabled = true;
    return;
  }
  const on = p.state === "online",
    boot = p.state === "starting";
  $("title").textContent = cap(p.name);
  $("status").className = p.state;
  $("status").innerHTML = "<i></i>" + cap(p.state);
  $("spec").textContent =
    "Android " + p.android + "  ·  " + p.width + " × " + p.height;
  $("power").disabled = boot;
  $("power").innerHTML =
    icon(on ? "power" : "play") +
    (on ? "Stop" : boot ? "Starting…" : "Start phone");
  $("tools").hidden = !on;
  if (!on) $("screen").hidden = true;
  $("placeholder").hidden = on && !$("screen").hidden;
  $("placeholder").innerHTML =
    icon(boot ? "clock-3" : on ? "smartphone" : "power") +
    (boot ? "Starting Android…" : on ? "Connecting…" : "Phone is off");
  $("avatar").innerHTML = icon(p.owner ? "user-round" : "bot");
  $("who").textContent = p.owner ? "You" : p.agent;
  $("access").textContent = p.owner
    ? "Agent access paused"
    : "Agent access enabled";
  $("take").innerHTML =
    icon(p.owner ? "bot" : "mouse-pointer-2") +
    (p.owner ? "Release to agent" : "Take control");
  $("take").className = p.owner ? "dark" : "primary";
  $("hint").innerHTML =
    icon(on ? "mouse-pointer-click" : "smartphone") +
    (on
      ? p.owner
        ? "Click, drag or type to use the phone"
        : "Take control to interact with the phone"
      : boot
        ? "Waiting for Android"
        : "Apps and data stay on this phone");
  $("refresh").disabled = !on;
}
function showProgress(items) {
  const panel = $("progress");
  panel.hidden = !items.length;
  const content = items
    .map((item) => {
      const running = item.state === "running";
      const label = running
        ? "In progress"
        : item.state === "done"
          ? "Completed"
          : "Stopped";
      const pct = item.percent;
      const meter = running
        ? '<progress max="100" ' +
          (pct === null ? "" : 'value="' + Number(pct) + '"') +
          "></progress>"
        : "";
      return (
        '<section class="job ' +
        item.state +
        '"><div>' +
        icon(
          running
            ? "activity"
            : item.state === "done"
              ? "check"
              : "circle-alert",
        ) +
        label +
        " · " +
        (item.source === "android" ? "Android" : esc(platform)) +
        (running && pct !== null ? "<span>" + Number(pct) + "%</span>" : "") +
        "</div><strong>" +
        esc(item.title) +
        "</strong><small>" +
        esc(item.detail) +
        "</small>" +
        meter +
        "</section>"
      );
    })
    .join("");
  if (panel.dataset.last !== content) {
    panel.innerHTML = content;
    panel.dataset.last = content;
  }
}
async function updateProgress() {
  const name = current;
  if (!document.hidden && name) {
    try {
      const jobs = await api(here("progress"));
      if (name === current) showProgress(jobs);
    } catch {
      showProgress([]);
    }
  }
  setTimeout(updateProgress, 850);
}
updateProgress();
function activity(events) {
  const data = JSON.stringify(events);
  if (lastFeed === data) return;
  lastFeed = data;
  $("feed").innerHTML =
    events
      .map((e) => {
        const title = e.action.startsWith("Opened ")
          ? "Opened " + cap(e.action.split(".").at(-1))
          : e.action;
        const id = !e.ok
          ? "circle-alert"
          : {
              Opened: "app-window",
              Pressed: "keyboard",
              Tapped: "mouse-pointer-click",
              Started: "power",
              Stopped: "power",
              Inspected: "scan-text",
              Located: "search",
              Swiped: "move-up-right",
              Typed: "text-cursor-input",
              Phone: "smartphone",
              Took: "hand",
              Released: "bot",
              Waited: "clock-3",
              Installed: "download",
            }[title.split(" ")[0]] || "activity";
        const date = new Date(e.time * 1000);
        const who =
          e.actor === "agent"
            ? device.agent
            : e.actor === "owner"
              ? "You"
              : "System";
        return (
          '<div class="entry"><span class="event-icon ' +
          esc(e.actor) +
          '">' +
          icon(id) +
          '</span><div><strong title="' +
          esc(e.action) +
          '">' +
          esc(title) +
          "</strong><small>" +
          esc(who) +
          '</small></div><time title="' +
          esc(date.toLocaleString()) +
          '">' +
          date.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }) +
          "</time></div>"
        );
      })
      .join("") || "<small>No activity yet</small>";
}
async function sync() {
  const id = ++requestId;
  try {
    const info = await api();
    if (id !== requestId) return;
    platform = info.platform || "macOS";
    $("hostLabel").textContent = platform === "macOS" ? "This Mac" : platform;
    $("space").textContent = info.free_gib + " GB free";
    $("space").classList.toggle("low", info.free_gib < 5);
    $("connection").className = "";
    $("connection").innerHTML = "<i></i>Local server";
    const selected =
      info.phones.find((p) => p.name === current) || info.phones[0];
    if (device?.name !== selected?.name || device?.state !== selected?.state) {
      revision++;
      frameTag = "";
      idleFrames = 0;
    }
    if (device?.owner !== selected?.owner) idleFrames = 0;
    device = selected;
    current = device?.name;
    render(info.phones);
    if (device) {
      const events = await api(here("activity"));
      if (id === requestId) activity(events);
    }
  } catch (e) {
    if (id !== requestId) return;
    $("connection").className = "bad";
    $("connection").innerHTML = "<i></i>Disconnected";
    if (e.message.startsWith("Session expired")) location.reload();
  }
}
async function poll() {
  if (!document.hidden) await sync();
  setTimeout(poll, device?.state === "offline" || !device ? 4000 : 2200);
}
async function preview() {
  let delay = 350;
  if (!document.hidden && device?.state === "online") {
    const rev = revision;
    try {
      const next = await api(
        here("screenshot?preview=true"),
        undefined,
        "preview",
      );
      if (rev === revision) {
        if (next) {
          idleFrames = 0;
          frameTag = next.tag || "";
          const old = frame;
          frame = URL.createObjectURL(next.blob);
          $("screen").src = frame;
          $("screen").hidden = false;
          $("placeholder").hidden = true;
          if (old) URL.revokeObjectURL(old);
        } else {
          idleFrames = Math.min(idleFrames + 1, 4);
        }
        delay = device.owner ? 65 + 40 * idleFrames : 320 + 220 * idleFrames;
      }
    } catch {
      if (rev === revision) {
        frameTag = "";
        $("screen").hidden = true;
        $("placeholder").hidden = false;
        $("placeholder").textContent = "Reconnecting…";
      }
      delay = 900;
    }
  }
  setTimeout(preview, delay);
}
function dialog(title, html) {
  $("dialogTitle").textContent = title;
  $("error").textContent = "";
  $("content").innerHTML = html;
  modal.showModal();
}
$("close").onclick = () => modal.close();
function form(title, html, submit, run) {
  dialog(
    title,
    "<form>" + html + '<button class="primary">' + submit + "</button></form>",
  );
  const f = modal.querySelector("form");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const button = f.querySelector("button");
    button.disabled = true;
    button.textContent = "Working…";
    try {
      await run(new FormData(f));
      if (f.isConnected) modal.close();
      sync();
    } catch (e) {
      showError(e);
    } finally {
      button.disabled = false;
      button.textContent = submit;
    }
  };
}
$("new").onclick = $("first").onclick = () =>
  form(
    "New phone",
    '<p>Android 16 · 720 × 1600 · Local storage</p><label>Phone ID<input name="name" required placeholder="pixel" pattern="[a-z][a-z0-9_\\-]{0,30}" maxlength="31" autofocus></label><label>Agent name<input name="agent" required placeholder="Codex" maxlength="40"></label>',
    "Create phone",
    async (data) => {
      const p = await api("", Object.fromEntries(data));
      select(p.name);
    },
  );
$("guide").onclick = () => {
  const name = esc(current || "pixel");
  const command = platform === "Windows" ? ".\\aos.cmd" : "./aos";
  dialog(
    "Connect an agent",
    `<p>Run these commands from your Agentic OS folder.</p><strong>CLI</strong><pre>${command} list
${command} start ${name}
${command} inspect ${name}
${command} batch ${name} examples/settings.json</pre><strong>MCP</strong><p>Use <code>uv</code> with the following arguments for stdio. Replace PROJECT with the full path to this folder.</p><pre>run --project "PROJECT" --locked --no-dev --inexact python -m agentic_os.cli mcp</pre><strong>REST</strong><p>Get the bearer token locally with <code>${command} token</code>.</p><pre>GET ${location.origin}/api/phones
POST /api/phones/${name}/batch

[{"op":"key","key":"home"}]</pre>`,
  );
};
$("power").onclick = async () => {
  const name = current;
  const stop = device.state === "online";
  const go = () => api("/" + name + (stop ? "/stop" : "/start"), {});
  if (stop)
    return form(
      "Stop " + cap(name) + "?",
      "<p>This turns off Android and keeps the phone’s apps and data. Any active task will be interrupted.</p>",
      "Stop phone",
      go,
    );
  $("power").disabled = true;
  try {
    await go();
    await sync();
  } catch (e) {
    showError(e);
  } finally {
    $("power").disabled = false;
  }
};
$("take").onclick = async () => {
  $("take").disabled = true;
  try {
    await api(here("control/" + (device.owner ? "release" : "take")), {});
    await sync();
  } catch (e) {
    showError(e);
  } finally {
    $("take").disabled = false;
  }
};
function canUse() {
  if (!device?.owner) {
    notify("Take control first to pause agent input.");
    return false;
  }
  return device.state === "online";
}
let queue = Promise.resolve();
function perform(step) {
  idleFrames = 0;
  const path = here("batch");
  const work = queue.then(() => api(path, [step]));
  queue = work.catch(() => {});
  return work;
}
function send(step) {
  if (canUse()) perform(step).then(sync).catch(showError);
}
document
  .querySelectorAll("[data-key]")
  .forEach((b) => (b.onclick = () => send({ op: "key", key: b.dataset.key })));
$("screen").onload = () => {
  $("device").classList.toggle(
    "landscape",
    $("screen").naturalWidth > $("screen").naturalHeight,
  );
};
function point(e) {
  const r = $("screen").getBoundingClientRect();
  const w = $("screen").naturalWidth || device.width,
    h = $("screen").naturalHeight || device.height;
  return [
    Math.max(
      0,
      Math.min(w - 1, Math.floor(((e.clientX - r.left) * w) / r.width)),
    ),
    Math.max(
      0,
      Math.min(h - 1, Math.floor(((e.clientY - r.top) * h) / r.height)),
    ),
  ];
}
$("screen").onpointerdown = (e) => {
  if (!canUse() || !e.isPrimary || e.button !== 0) return;
  document.activeElement.blur();
  $("screen").setPointerCapture(e.pointerId);
  gesture = { start: point(e), time: Date.now(), rev: revision };
};
$("screen").onpointercancel = () => (gesture = null);
$("screen").onpointerup = (e) => {
  if (!gesture || !e.isPrimary || gesture.rev !== revision) return;
  const [x, y] = gesture.start,
    [x2, y2] = point(e),
    ms = Math.min(5000, Date.now() - gesture.time);
  gesture = null;
  send(
    Math.hypot(x2 - x, y2 - y) < 15 && ms < 450
      ? { op: "tap", x, y }
      : { op: "swipe", x, y, x2, y2, ms: Math.max(80, ms) },
  );
};
$("screen").oncontextmenu = (e) => e.preventDefault();
$("type").onclick = () => {
  if (canUse())
    form(
      "Type on phone",
      '<label>Text for the focused Android field<input name="text" pattern="[ -~]+" required maxlength="1000" autocomplete="off" autofocus></label><small>Use printable English keyboard characters.</small>',
      "Send text",
      (d) => perform({ op: "text", text: d.get("text") }),
    );
};
$("apps").onclick = async () => {
  if (!canUse()) return;
  dialog("Open app", "<p>Reading installed apps…</p>");
  try {
    const apps = await api(here("apps"));
    if (!modal.open || $("dialogTitle").textContent !== "Open app") return;
    $("content").innerHTML = apps
      .map(
        (pkg) =>
          '<button class="app"><strong>' +
          esc(cap(pkg.split(".").at(-1))) +
          "</strong><small>" +
          esc(pkg) +
          "</small></button>",
      )
      .join("");
    modal.querySelectorAll(".app").forEach(
      (b, i) =>
        (b.onclick = () => {
          modal.close();
          send({ op: "open", package: apps[i] });
        }),
    );
  } catch (e) {
    showError(e);
  }
};
$("install").onclick = () => {
  if (canUse()) {
    uploadingTo = current;
    $("file").click();
  }
};
$("file").onchange = async () => {
  if (!$("file").files.length || uploadingTo !== current) return;
  const data = new FormData();
  data.append("file", $("file").files[0]);
  $("file").value = "";
  notify("Installing APK…");
  try {
    await api(here("install"), data);
    notify("APK installed");
    sync();
  } catch (e) {
    showError(e);
  }
};
$("capture").onclick = async () => {
  const a = document.createElement("a");
  a.download = current + "-" + Date.now() + ".png";
  try {
    a.href = URL.createObjectURL(
      await api(here("screenshot"), undefined, "blob"),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) {
    showError(e);
  }
};
$("focus").onclick = () => {
  const focused = document.body.classList.toggle("focus");
  $("focus").innerHTML = icon(focused ? "shrink" : "expand");
  $("focus").title = focused ? "Exit focus mode" : "Focus mode";
  $("focus").setAttribute("aria-label", $("focus").title);
};
document.addEventListener("keydown", (e) => {
  if (modal.open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Escape" && document.body.classList.contains("focus"))
    return $("focus").click();
  if (!device?.owner || device.state !== "online" || e.key === "Tab") return;
  if (
    document.activeElement.tagName === "BUTTON" &&
    ["Enter", " "].includes(e.key) &&
    document.activeElement.matches(":focus-visible")
  )
    return;
  const key = {
    Enter: "enter",
    Escape: "back",
    Backspace: "delete",
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
  }[e.key];
  if (!key && !/^[ -~]$/.test(e.key)) return;
  e.preventDefault();
  send(key ? { op: "key", key } : { op: "text", text: e.key });
});
for (const id of ["activity", "inspect"])
  $(id).onclick = () => {
    $("activity").classList.toggle("active", id === "activity");
    $("inspect").classList.toggle("active", id === "inspect");
    $("tree").hidden = id !== "inspect";
    $("feed").hidden = id === "inspect";
  };
$("refresh").onclick = async () => {
  if (!canUse()) return;
  $("nodes").textContent = "Reading screen…";
  $("refresh").disabled = true;
  const rev = revision;
  try {
    const data = (await perform({ op: "inspect" })).results[0];
    if (rev !== revision) return;
    $("nodes").innerHTML =
      "<strong>" + esc(data.package || "Android") + "</strong>";
    for (const node of data.nodes) {
      const [l, t, r, b] = node.bounds;
      const el = document.createElement("button");
      el.innerHTML =
        esc(node.text || node.description || node.id || node.role) +
        "<small>" +
        [l, t, r, b].join(", ") +
        "</small>";
      el.onclick = () =>
        send({
          op: "tap",
          x: Math.floor((l + r) / 2),
          y: Math.floor((t + b) / 2),
        });
      $("nodes").append(el);
    }
  } catch (e) {
    $("nodes").textContent = e.message;
  } finally {
    $("refresh").disabled = false;
  }
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) sync();
});
poll();
preview();
