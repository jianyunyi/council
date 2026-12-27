param([int]$AppPid, [ValidateSet('inspect','cancel','select','create','restore')] [string]$Action = 'inspect', [string]$Title, [string]$Folder)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class CouncilWindowProbe {
  public delegate bool Callback(IntPtr handle, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Callback callback, IntPtr data);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr handle, StringBuilder text, int maximum);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr handle, StringBuilder text, int maximum);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr handle, int command);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr handle, int id);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr handle, uint message, IntPtr wParam, string lParam);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);
  public class Record { public long handle; public uint pid; public string title; public string className; public bool visible; }
  public static Record[] List() {
    var list = new List<Record>();
    EnumWindows((handle,data) => {
      uint pid; GetWindowThreadProcessId(handle,out pid);
      var title=new StringBuilder(1024); GetWindowText(handle,title,title.Capacity);
      var type=new StringBuilder(256); GetClassName(handle,type,type.Capacity);
      list.Add(new Record {handle=handle.ToInt64(),pid=pid,title=title.ToString(),className=type.ToString(),visible=IsWindowVisible(handle)}); return true;
    },IntPtr.Zero); return list.ToArray();
  }
}
"@
$dialogAction = $Action -in 'cancel', 'select', 'create'
$processes = @()
$ids = [System.Collections.Generic.HashSet[int]]::new()
[void]$ids.Add($AppPid)
if (!$dialogAction) {
  $processes = @(Get-CimInstance Win32_Process)
  do {
    $added = $false
    foreach ($process in $processes) {
      if ($ids.Contains([int]$process.ParentProcessId) -and $ids.Add([int]$process.ProcessId)) { $added = $true }
    }
  } while ($added)
}
$watch = [Diagnostics.Stopwatch]::StartNew()
do {
  $windows = @([CouncilWindowProbe]::List() | Where-Object { $ids.Contains([int]$_.pid) })
  $dialog = $windows | Where-Object { $_.pid -eq $AppPid -and $_.className -eq '#32770' -and $_.visible -and (!$Title -or $_.title -eq $Title) } | Select-Object -First 1
  if ($dialog -or !$dialogAction) { break }
  Start-Sleep -Milliseconds 120
} while ($watch.ElapsedMilliseconds -lt 12000)
if ($Action -eq 'restore') {
  $window = $windows | Where-Object { $_.pid -eq $AppPid -and $_.visible } | Select-Object -First 1
  if ($window) { [void][CouncilWindowProbe]::ShowWindow([IntPtr]$window.handle, 9); [void][CouncilWindowProbe]::SetForegroundWindow([IntPtr]$window.handle) }
}
$controls = @()
$createdFolder = $null
if ($dialog) {
  $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$dialog.handle)
  $newFolder = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '{E44616AD-6DF1-4B94-85A4-E465AE8A19DB}'))
  if ($newFolder) {
    $controls = @([pscustomobject]@{ id=$newFolder.Current.AutomationId; enabled=$newFolder.Current.IsEnabled })
  }
  if ($Action -eq 'cancel') {
    $button = [CouncilWindowProbe]::GetDlgItem([IntPtr]$dialog.handle, 2)
    if ($button -eq [IntPtr]::Zero) { throw 'Native cancel button missing' }
    if (![CouncilWindowProbe]::PostMessage($button, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'Could not click native cancel button' }
  }
  if ($Action -eq 'create') {
    $address = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '1001'))
    if (!$address -or !$address.Current.Name.EndsWith((': ' + $Folder), [StringComparison]::OrdinalIgnoreCase)) { throw 'Native dialog must show the isolated parent folder before creation' }
    $startedWith = @(Get-ChildItem -LiteralPath $Folder -Directory | Select-Object -ExpandProperty FullName)
    if (!$newFolder) { throw 'Native new-folder button missing' }
    $invoke = $newFolder.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $invoke.Invoke()
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
      $createdFolder = Get-ChildItem -LiteralPath $Folder -Directory | Where-Object { $_.FullName -notin $startedWith } | Select-Object -First 1 -ExpandProperty FullName
      if ($createdFolder) { break }
      Start-Sleep -Milliseconds 120
    } while ($watch.ElapsedMilliseconds -lt 6000)
    if (!$createdFolder) { throw 'Native dialog did not create a folder' }
    $Folder = $createdFolder
  }
  if ($Action -in 'select', 'create') {
    $edit = [CouncilWindowProbe]::GetDlgItem([IntPtr]$dialog.handle, 1152)
    if ($edit -eq [IntPtr]::Zero) { throw 'Native folder input 1152 missing' }
    [void][CouncilWindowProbe]::SendMessage($edit, 0x000C, [IntPtr]::Zero, $Folder)
    $button = [CouncilWindowProbe]::GetDlgItem([IntPtr]$dialog.handle, 1)
    if ($button -eq [IntPtr]::Zero) { throw 'Native select button missing' }
    if (![CouncilWindowProbe]::PostMessage($button, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'Could not click native select button' }
  }
}
if ($dialogAction -and !$dialog) { throw 'Native dialog missing during action' }
[pscustomobject]@{ windows=$windows; controls=$controls; processes=@($processes | Where-Object { $ids.Contains([int]$_.ProcessId) } | Select-Object ProcessId,ParentProcessId,Name); dialog=$dialog; createdFolder=$createdFolder } | ConvertTo-Json -Depth 7
