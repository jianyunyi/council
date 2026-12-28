param([Parameter(Mandatory)][int]$AppPid)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class BrowserBounds {
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, [Out] int[] rect);
  [DllImport("user32.dll")] static extern int MapWindowPoints(IntPtr from, IntPtr to, [In,Out] int[] rect, int count);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  public static int[] Read(IntPtr parent) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var child = IntPtr.Zero;
    while ((child = FindWindowEx(parent, child, "WRY_WEBVIEW", null)) != IntPtr.Zero) {
      var rect = new int[4];
      if (!IsWindowVisible(child) || !GetWindowRect(child, rect)) continue;
      MapWindowPoints(IntPtr.Zero, parent, rect, 2);
      if (rect[1] > 0) return rect;
    }
    throw new Exception("No visible browser child window");
  }
}
"@
$window = (Get-Process -Id $AppPid).MainWindowHandle
if (!$window) { throw 'Council window missing' }
[BrowserBounds]::Read($window) | ConvertTo-Json -Compress
