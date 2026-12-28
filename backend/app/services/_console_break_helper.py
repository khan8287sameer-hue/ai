"""Short-lived helper that raises CTRL_BREAK on a ConPTY session console.

Usage: ``python _console_break_helper.py <console_process_pid> [c|b]``

Raw input written to a ConPTY input pipe (including ``0x03``) is treated as
text by the hosted shell, so it does not interrupt a running foreground
command. Windows console control events do: this helper detaches from the
backend's console, attaches to the pseudo console of the target shell process
and raises a console control event for every process sharing that console.

It runs as a separate process so the backend never detaches its own console.
The helper itself is attached to the target console, so it is terminated by the
event it raised; that is expected.

Exit codes: 0 = event raised, 2 = bad arguments, 3 = could not attach,
4 = event generation failed. On Windows the helper may also exit with
STATUS_CONTROL_C_EXIT (0xC000013A / 3221225786) after a successful raise.
"""

from __future__ import annotations

import ctypes
import os
import sys
import time

CTRL_C_EVENT = 0
CTRL_BREAK_EVENT = 1


def main(argv: list[str]) -> int:
    if os.name != "nt" or len(argv) < 2:
        return 2
    try:
        pid = int(argv[1])
    except ValueError:
        return 2
    mode = CTRL_BREAK_EVENT
    if len(argv) >= 3 and argv[2].lower() == "c":
        mode = CTRL_C_EVENT

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.FreeConsole()
    if not kernel32.AttachConsole(pid):
        return 3
    if not kernel32.GenerateConsoleCtrlEvent(mode, 0):
        return 4
    # Give Windows a moment to deliver the queued event before we exit; the
    # event usually terminates this helper, which is fine.
    time.sleep(0.2)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
