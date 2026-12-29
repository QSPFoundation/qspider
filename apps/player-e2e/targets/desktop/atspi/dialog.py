#!/usr/bin/env python3
"""Drives the qSpider desktop app's native GTK file chooser through AT-SPI (accessibility).

No keystrokes: the chooser's show_location action reveals the location entry, the entry's
EditableText takes the path, and the entry's activate action (Return) confirms. Clicking the Open
button through AT-SPI does not confirm a path typed into the location entry, so it is not used.

Usage: dialog.py open <path> [timeout_s]   choose <path> and confirm; exit 1 with a message on failure
       dialog.py dump [timeout_s]           print the dialog's accessible tree (debugging)
open prints `STAGE <name>` lines on stdout at its steps (dialog, location, path-set), which
native-dialog.ts times into its timeline line. Any failure is one message line on stderr; an
unexpected exception's traceback follows it as lines starting with '|'.
Needs: an AT-SPI bus and registry in the session, GTK on X11. No dependence on UI language.
Runs only inside run-desktop-e2e.mjs's private session (it refuses otherwise), never on the desktop's
own accessibility bus.
"""
import os
import sys
import time
import traceback


def refuse_outside_private_session():
    # Same checks as with-a11y-bus.sh and private-session.ts. Runs before Atspi is imported, since
    # importing it connects to the session's accessibility bus.
    def refuse(reason):
        print(f"dialog.py: refusing to run: {reason}; run it through pnpm e2e:desktop "
              "(apps/player-e2e/targets/desktop/run-desktop-e2e.mjs)", file=sys.stderr)
        raise SystemExit(1)

    if os.environ.get("QSPIDER_E2E_PRIVATE_SESSION") != "1":
        refuse("QSPIDER_E2E_PRIVATE_SESSION is not set")
    bus = os.environ.get("DBUS_SESSION_BUS_ADDRESS", "")
    if not bus:
        refuse("DBUS_SESSION_BUS_ADDRESS is not set")
    if f"/run/user/{os.getuid()}/bus" in bus:
        refuse(f"DBUS_SESSION_BUS_ADDRESS is the desktop session bus ({bus})")


refuse_outside_private_session()

import gi  # noqa: E402

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

APP_NAME = "qspider"
POLL_S = 0.1


def fail(message):
    print(message, file=sys.stderr)
    raise SystemExit(1)


def stage(name):
    # A step reached, for native-dialog.ts's timeline (it stamps each line as it arrives).
    print(f"STAGE {name}", flush=True)


def fail_unexpected(error):
    # One message line (a GLib.Error's message may span lines; native-dialog.ts would keep only the
    # last), then the traceback as '|' detail lines.
    message = " / ".join(line.strip() for line in str(error).splitlines() if line.strip())
    print(f"unexpected {type(error).__name__}: {message}", file=sys.stderr)
    for line in traceback.format_exception(error):
        for part in line.rstrip("\n").split("\n"):
            print(f"| {part}", file=sys.stderr)
    raise SystemExit(1)


def vanished(error):
    # AT-SPI has no error code for this (it is the generic IPC error), only the message.
    return "does not exist" in str(error)


def walk(find, timeout):
    # GTK rebuilds the chooser's tree while it is walked, so an object can be gone by the time it is
    # read. That walk saw a tree that no longer exists: start again on the current one. Any other
    # error, or a tree still changing at the timeout, is raised.
    deadline = time.time() + timeout
    while True:
        try:
            return find()
        except GLib.Error as error:
            if not vanished(error) or time.time() > deadline:
                raise
        time.sleep(POLL_S)


def poll(find, timeout, what):
    deadline = time.time() + timeout
    while True:
        found = walk(find, deadline - time.time())
        if found is not None:
            return found
        if time.time() > deadline:
            fail(f"{what} did not appear within {timeout}s")
        time.sleep(POLL_S)


def children(node):
    for i in range(node.get_child_count() if node is not None else 0):
        child = node.get_child_at_index(i)
        if child is not None:
            yield child


def descendants(node):
    for child in children(node):
        yield child
        yield from descendants(child)


def showing(node):
    return node.get_state_set().contains(Atspi.StateType.SHOWING)


def dialog_open():
    return walk(find_dialog, 1) is not None


def find_dialog():
    for app in children(Atspi.get_desktop(0)):
        if APP_NAME in (app.get_name() or "").lower():
            for win in children(app):
                if win.get_role() == Atspi.Role.FILE_CHOOSER:
                    return win
    return None


def action_index(node, name):
    if "Action" not in node.get_interfaces():
        return None
    act = node.get_action_iface()
    for i in range(act.get_n_actions()):
        if act.get_action_name(i) == name:
            return i
    return None


def entry_text(entry):
    # Called through Atspi.Text: on the Accessible, get_text resolves to an unrelated method.
    return Atspi.Text.get_text(entry, 0, Atspi.Text.get_character_count(entry))


def do_action(node, name):
    index = action_index(node, name)
    if index is None:
        fail(f"{node.get_role_name()} {node.get_name()!r} has no {name!r} action")
    node.get_action_iface().do_action(index)


def open_path(path, timeout):
    dialog = poll(find_dialog, timeout, "The native file dialog")
    stage("dialog")
    widget = walk(
        lambda: next((n for n in descendants(dialog) if action_index(n, "show_location") is not None), None),
        timeout,
    )
    if widget is None:
        fail("The file chooser exposes no show_location action")
    do_action(widget, "show_location")
    entry = poll(
        lambda: next(
            (n for n in descendants(dialog) if "EditableText" in n.get_interfaces() and showing(n)), None
        ),
        timeout,
        "The file chooser's location entry",
    )
    stage("location")
    entry.get_editable_text_iface().set_text_contents(path)
    stage("path-set")
    # GTK's location entry autocompletes: the first activation (Return) may only accept the
    # completion, so activate until the dialog closes, at most 3 times. Before each, the entry must
    # still hold `path`: a completion that changed it would open a different file.
    for _ in range(3):
        if not dialog_open():
            break
        try:
            text = entry_text(entry)
        except Exception:
            if not dialog_open():  # it closed between the check and the read
                break
            raise
        if text != path:
            fail(f"The native file dialog changed the path {path} to {text}")
        do_action(entry, "activate")
        deadline = time.time() + 1
        while dialog_open() and time.time() < deadline:
            time.sleep(POLL_S)
    if dialog_open():
        fail(f"The native file dialog did not accept {path}")


def dump(node, depth=0):
    actions = ""
    if "Action" in node.get_interfaces():
        act = node.get_action_iface()
        actions = " actions=" + "/".join(act.get_action_name(i) for i in range(act.get_n_actions()))
    state = "visible" if showing(node) else "hidden"
    print(f"{'  ' * depth}{node.get_role_name()} name={node.get_name()!r} [{state}]{actions}")
    for child in children(node):
        dump(child, depth + 1)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "open" and len(sys.argv) >= 3:
        try:
            open_path(sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 15)
        except Exception as error:  # SystemExit (fail) is not an Exception, so it passes through
            fail_unexpected(error)
    elif mode == "dump":
        dump(poll(find_dialog, float(sys.argv[2]) if len(sys.argv) > 2 else 15, "The native file dialog"))
    else:
        fail(__doc__)
