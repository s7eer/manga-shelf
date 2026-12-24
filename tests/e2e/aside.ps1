# Starts the packed app for a test beside the screen: it comes up minimized and without the focus, is moved far to the left
# and only then opened there. So whoever works at this PC sees nothing of it (quiet.cjs does the same for the development
# build, which can load a file before the app). Waits until the app has ended and hands on its exit code.
param([Parameter(Mandatory)][string]$Exe, [string]$Arguments = '')
Add-Type @"
using System; using System.ComponentModel; using System.Runtime.InteropServices;
public static class Aside {
  const int Away = 30000;
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Start { public int cb; public string a; public string desktop; public string title; public int x, y, w, h, cw, ch, fill, flags; public short show, b; public IntPtr c, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] struct Place { public int length, flags, show, minX, minY, maxX, maxY; public Rect normal; }
  delegate bool Each(IntPtr window, IntPtr more);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string exe, string line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string folder, ref Start start, out Started started);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr more);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr window, ref Place place);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int which);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr window, int which, int value);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr window, uint key, byte alpha, uint flags);
  public static int Run(string exe, string arguments) {
    // Minimized, not in front: Windows takes this for the first time a program shows a window.
    Start start = new Start(); start.cb = Marshal.SizeOf(typeof(Start)); start.flags = 1; start.show = 7; Started started;
    if (!CreateProcess(exe, "\"" + exe + "\" " + arguments, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref start, out started)) throw new Win32Exception();
    while (WaitForSingleObject(started.process, 40) != 0) EnumWindows((window, more) => {
      int pid; GetWindowThreadProcessId(window, out pid); Place place = new Place(); place.length = Marshal.SizeOf(typeof(Place));
      if (pid != started.pid || !IsWindowVisible(window) || !GetWindowPlacement(window, ref place) || place.normal.right - place.normal.left < 60) return true;
      if (place.normal.left <= -Away / 2) return true;
      // Windows brings a window that is opened beside the screen back onto it, so it is opened unseen and moved then.
      SetWindowLong(window, -20, GetWindowLong(window, -20) | 0x80000); SetLayeredWindowAttributes(window, 0, 0, 2);
      if (IsIconic(window)) ShowWindow(window, 4);
      Rect at; GetWindowRect(window, out at); SetWindowPos(window, new IntPtr(1), at.left - Away, at.top, 0, 0, 0x11);
      SetLayeredWindowAttributes(window, 0, 255, 2);
      return true;
    }, IntPtr.Zero);
    int code; GetExitCodeProcess(started.process, out code); return code;
  }
}
"@
exit [Aside]::Run($Exe, $Arguments)
