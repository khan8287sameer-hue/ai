"""Native Windows folder picker backend service.

Provides a way to open a native Windows folder selection dialog from the
elevyn.log backend running on the local machine. This is used by the
Integrated Terminal's folder picker integration so users can select
folders from their Windows desktop without relying on browser file inputs
(which don't expose full paths for security reasons).

Uses Python's tkinter filedialog as the native file picker, with a
PowerShell-based fallback using .NET's FolderBrowserDialog if tkinter
is not available.
"""

from __future__ import annotations

import subprocess
import sys
import tkinter as tk
from tkinter import filedialog
from typing import Optional


def pick_folder_via_tkinter() -> Optional[str]:
    """Open a native Windows folder picker dialog using tkinter.

    Returns the selected folder path, or None if the user cancelled.
    """
    try:
        root = tk.Tk()
        root.withdraw()  # Hide the main tkinter window
        root.attributes("-topmost", True)  # Bring dialog to front
        folder = filedialog.askdirectory(
            title="Select Project Folder",
            mustexist=True,
        )
        root.destroy()
        if folder:
            return folder
        return None
    except Exception:
        return None


def pick_folder_via_powershell() -> Optional[str]:
    """Open a native Windows folder picker dialog using PowerShell/.NET.

    Uses System.Windows.Forms.FolderBrowserDialog via PowerShell.
    Falls back if .NET Forms is not available.
    """
    try:
        script = r'''
        Add-Type -AssemblyName System.Windows.Forms
        $folderBrowser = New-Object System.Windows.Forms.FolderBrowserDialog
        $folderBrowser.Description = "Select Project Folder"
        $folderBrowser.ShowNewFolderButton = $false
        $result = $folderBrowser.ShowDialog()
        if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
            $folderBrowser.SelectedPath
        }
        '''
        completed = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=30.0,
            creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
        )
        if completed.returncode == 0 and completed.stdout.strip():
            return completed.stdout.strip()
        return None
    except Exception:
        return None


def pick_folder() -> Optional[str]:
    """Open a native Windows folder picker dialog.

    Tries tkinter first, then falls back to PowerShell/.NET FolderBrowserDialog.
    Returns the selected folder path, or None if the user cancelled or no
    picker is available.
    """
    result = pick_folder_via_tkinter()
    if result:
        return result
    return pick_folder_via_powershell()
