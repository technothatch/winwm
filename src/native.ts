/**
 * PowerShell + C# interop shim for winwm.
 *
 * Kept as a string (rather than a .ps1 asset) so the published package only
 * needs the compiled `dist/` folder. Written to a temp file at runtime to avoid
 * Windows command-line length limits.
 *
 * Notable behaviour:
 *  - arming per-monitor DPI awareness v2 so rects and SetWindowPos use physical
 *    pixels on mixed-DPI setups;
 *  - enumerating via EnumWindows (not Get-Process/MainWindowHandle) so dialogs,
 *    owned windows, tool windows and UWP frames are all reachable;
 *  - resolving ApplicationFrameHost windows to the hosted app process;
 *  - filtering DWM-cloaked windows (hidden UWP shells report as visible);
 *  - attaching thread input for one call to defeat the foreground lock.
 */
export const WINWM_PS = String.raw`param(
  [string]$Action = "list",
  [long]$Handle = 0,
  [int]$X = 0,
  [int]$Y = 0,
  [int]$Width = 0,
  [int]$Height = 0,
  [switch]$Force,
  [switch]$All
)

$ErrorActionPreference = "Stop"

$cs = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public class WinwmNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct MONITORINFOEX {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
  }

  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  public delegate bool MonitorProc(IntPtr hMonitor, IntPtr hdc, IntPtr rect, IntPtr data);

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr h, int idx);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfoW(IntPtr m, ref MONITORINFOEX mi);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorProc cb, IntPtr l);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m, int type, out uint dx, out uint dy);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  const uint GW_OWNER = 4;
  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x00000080;
  const int DWMWA_CLOAKED = 14;
  const uint MONITOR_DEFAULTTONEAREST = 2;
  const uint SWP_NOZORDER = 0x0004;
  const uint SWP_NOACTIVATE = 0x0010;
  const uint WM_CLOSE = 0x0010;
  const int SW_RESTORE = 9;
  const int MDT_EFFECTIVE_DPI = 0;

  static WinwmNative() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
    catch { try { SetProcessDPIAware(); } catch { } }
  }

  static string Esc(string s) {
    if (s == null) return "";
    StringBuilder b = new StringBuilder();
    foreach (char c in s) {
      if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); }
      else if (c == '\n') b.Append("\\n");
      else if (c == '\r') b.Append("\\r");
      else if (c == '\t') b.Append("\\t");
      else if (c < ' ') b.Append(' ');
      else b.Append(c);
    }
    return b.ToString();
  }

  static string Text(IntPtr h) {
    StringBuilder b = new StringBuilder(1024);
    int n = GetWindowTextW(h, b, b.Capacity);
    return b.ToString(0, n < 0 ? 0 : n);
  }

  static string Class(IntPtr h) {
    StringBuilder b = new StringBuilder(512);
    int n = GetClassNameW(h, b, b.Capacity);
    return b.ToString(0, n < 0 ? 0 : n);
  }

  static string ProcName(uint pid) {
    if (pid == 0) return "";
    try { using (Process p = Process.GetProcessById((int)pid)) return p.ProcessName; }
    catch { return ""; }
  }

  static bool Cloaked(IntPtr h) {
    int v;
    if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out v, sizeof(int)) != 0) return false;
    return v != 0;
  }

  // UWP apps live in ApplicationFrameHost.exe; the real app pid is on a
  // Windows.UI.Core.CoreWindow child of the frame.
  static uint HostedPid(IntPtr frame) {
    uint hosted = 0;
    EnumChildWindows(frame, delegate(IntPtr child, IntPtr l) {
      if (Class(child) == "Windows.UI.Core.CoreWindow") {
        uint p;
        GetWindowThreadProcessId(child, out p);
        if (p != 0) hosted = p;
      }
      return true;
    }, IntPtr.Zero);
    return hosted;
  }

  static List<IntPtr> MonitorHandles() {
    List<IntPtr> list = new List<IntPtr>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, IntPtr r, IntPtr l) {
      list.Add(m);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static int MonitorIndex(IntPtr h) {
    IntPtr m = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
    List<IntPtr> list = MonitorHandles();
    int idx = list.IndexOf(m);
    return idx < 0 ? 0 : idx;
  }

  static string MonitorDevice(IntPtr h) {
    IntPtr m = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
    MONITORINFOEX mi = new MONITORINFOEX();
    mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
    if (!GetMonitorInfoW(m, ref mi)) return "";
    return mi.szDevice;
  }

  static double MonitorScale(IntPtr h) {
    IntPtr m = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
    uint dx, dy;
    if (GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, out dx, out dy) != 0 || dx == 0) return 1.0;
    return Math.Round(dx / 96.0, 3);
  }

  public static string ListJson(bool includeAll) {
    StringBuilder json = new StringBuilder();
    json.Append("[");
    bool first = true;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!includeAll && !IsWindowVisible(h)) return true;
      int ex = GetWindowLongW(h, GWL_EXSTYLE);
      if (!includeAll && (ex & WS_EX_TOOLWINDOW) != 0) return true;
      if (!includeAll && Cloaked(h)) return true;
      string title = Text(h);
      string cls = Class(h);
      bool isFrame = cls == "ApplicationFrameWindow";
      if (!includeAll && title.Length == 0 && !isFrame) return true;
      if (!includeAll && isFrame && Cloaked(h)) return true;

      uint pid;
      GetWindowThreadProcessId(h, out pid);
      uint hosted = isFrame ? HostedPid(h) : 0;
      uint realPid = hosted != 0 ? hosted : pid;

      RECT r;
      if (!GetWindowRect(h, out r)) { r.Left = 0; r.Top = 0; r.Right = 0; r.Bottom = 0; }

      if (!first) json.Append(",");
      first = false;
      json.Append("{\"handle\":").Append(h.ToInt64());
      json.Append(",\"pid\":").Append(realPid);
      json.Append(",\"hostPid\":").Append(isFrame ? pid : 0);
      json.Append(",\"processName\":\"").Append(Esc(ProcName(realPid))).Append("\"");
      json.Append(",\"hostProcessName\":\"").Append(Esc(isFrame ? ProcName(pid) : "")).Append("\"");
      json.Append(",\"title\":\"").Append(Esc(title)).Append("\"");
      json.Append(",\"className\":\"").Append(Esc(cls)).Append("\"");
      json.Append(",\"owner\":").Append(GetWindow(h, GW_OWNER).ToInt64());
      json.Append(",\"visible\":").Append(IsWindowVisible(h) ? "true" : "false");
      json.Append(",\"minimized\":").Append(IsIconic(h) ? "true" : "false");
      json.Append(",\"maximized\":").Append(IsZoomed(h) ? "true" : "false");
      json.Append(",\"x\":").Append(r.Left);
      json.Append(",\"y\":").Append(r.Top);
      json.Append(",\"width\":").Append(r.Right - r.Left);
      json.Append(",\"height\":").Append(r.Bottom - r.Top);
      json.Append(",\"monitorIndex\":").Append(MonitorIndex(h));
      json.Append(",\"monitorDevice\":\"").Append(Esc(MonitorDevice(h))).Append("\"");
      json.Append(",\"scale\":").Append(MonitorScale(h).ToString(System.Globalization.CultureInfo.InvariantCulture));
      json.Append("}");
      return true;
    }, IntPtr.Zero);
    json.Append("]");
    return json.ToString();
  }

  public static string MonitorsJson() {
    StringBuilder json = new StringBuilder("[");
    List<IntPtr> list = MonitorHandles();
    for (int i = 0; i < list.Count; i++) {
      IntPtr m = list[i];
      MONITORINFOEX mi = new MONITORINFOEX();
      mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
      if (!GetMonitorInfoW(m, ref mi)) continue;
      uint dx, dy;
      GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, out dx, out dy);
      if (i > 0) json.Append(",");
      json.Append("{\"index\":").Append(i);
      json.Append(",\"device\":\"").Append(Esc(mi.szDevice)).Append("\"");
      json.Append(",\"primary\":").Append((mi.dwFlags & 1) != 0 ? "true" : "false");
      json.Append(",\"x\":").Append(mi.rcMonitor.Left);
      json.Append(",\"y\":").Append(mi.rcMonitor.Top);
      json.Append(",\"width\":").Append(mi.rcMonitor.Right - mi.rcMonitor.Left);
      json.Append(",\"height\":").Append(mi.rcMonitor.Bottom - mi.rcMonitor.Top);
      json.Append(",\"workX\":").Append(mi.rcWork.Left);
      json.Append(",\"workY\":").Append(mi.rcWork.Top);
      json.Append(",\"workWidth\":").Append(mi.rcWork.Right - mi.rcWork.Left);
      json.Append(",\"workHeight\":").Append(mi.rcWork.Bottom - mi.rcWork.Top);
      json.Append(",\"dpi\":").Append(dx);
      json.Append(",\"scale\":").Append(Math.Round(dx / 96.0, 3).ToString(System.Globalization.CultureInfo.InvariantCulture));
      json.Append("}");
    }
    json.Append("]");
    return json.ToString();
  }

  public static string Focus(long handle) {
    IntPtr h = new IntPtr(handle);
    if (!IsWindow(h)) return "{\"ok\":false,\"reason\":\"invalid handle\"}";
    bool wasMinimized = IsIconic(h);
    if (wasMinimized) ShowWindow(h, SW_RESTORE);

    IntPtr fg = GetForegroundWindow();
    if (fg == h) return "{\"ok\":true,\"restored\":false,\"alreadyFocused\":true}";

    uint fgPid;
    uint fgThread = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out fgPid);
    uint myThread = GetCurrentThreadId();
    bool attached = false;
    if (fgThread != 0 && fgThread != myThread) attached = AttachThreadInput(myThread, fgThread, true);
    try {
      BringWindowToTop(h);
      bool ok = SetForegroundWindow(h);
      if (!ok) { SwitchToThisWindow(h, true); ok = GetForegroundWindow() == h; }
      bool isFg = GetForegroundWindow() == h;
      return "{\"ok\":" + (isFg ? "true" : "false")
        + ",\"restored\":" + (wasMinimized ? "true" : "false")
        + ",\"alreadyFocused\":false"
        + ",\"attachedThreadInput\":" + (attached ? "true" : "false")
        + ",\"setForegroundWindowReturned\":" + (ok ? "true" : "false") + "}";
    } finally {
      if (attached) AttachThreadInput(myThread, fgThread, false);
    }
  }

  public static string Move(long handle, int x, int y, int width, int height) {
    IntPtr h = new IntPtr(handle);
    if (!IsWindow(h)) return "{\"ok\":false,\"reason\":\"invalid handle\"}";
    if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
    bool ok = SetWindowPos(h, IntPtr.Zero, x, y, width, height, SWP_NOZORDER | SWP_NOACTIVATE);
    RECT r;
    if (!GetWindowRect(h, out r)) { r.Left = x; r.Top = y; r.Right = x + width; r.Bottom = y + height; }
    return "{\"ok\":" + (ok ? "true" : "false")
      + ",\"x\":" + r.Left + ",\"y\":" + r.Top
      + ",\"width\":" + (r.Right - r.Left) + ",\"height\":" + (r.Bottom - r.Top)
      + ",\"monitorIndex\":" + MonitorIndex(h)
      + ",\"monitorDevice\":\"" + Esc(MonitorDevice(h)) + "\""
      + ",\"scale\":" + MonitorScale(h).ToString(System.Globalization.CultureInfo.InvariantCulture) + "}";
  }

  public static string Close(long handle, bool force) {
    IntPtr h = new IntPtr(handle);
    if (!IsWindow(h)) return "{\"ok\":false,\"reason\":\"invalid handle\"}";
    if (force) {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      try { Process.GetProcessById((int)pid).Kill(); return "{\"ok\":true,\"method\":\"kill\"}"; }
      catch (Exception e) { return "{\"ok\":false,\"method\":\"kill\",\"reason\":\"" + Esc(e.Message) + "\"}"; }
    }
    bool ok = PostMessageW(h, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
    return "{\"ok\":" + (ok ? "true" : "false") + ",\"method\":\"wm_close\"}";
  }
}
'@

try {
  Add-Type -TypeDefinition $cs -Language CSharp
} catch {
  # Type already loaded in this process; ignore duplicate definition errors.
  if (-not ("WinwmNative" -as [type])) { throw }
}

switch ($Action) {
  "list"      { [WinwmNative]::ListJson([bool]$All) }
  "monitors"  { [WinwmNative]::MonitorsJson() }
  "focus"     { [WinwmNative]::Focus($Handle) }
  "move"      { [WinwmNative]::Move($Handle, $X, $Y, $Width, $Height) }
  "close"     { [WinwmNative]::Close($Handle, [bool]$Force) }
  default     { throw "unknown action: $Action" }
}
`;
