Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = root
shell.Run "pwsh -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & root & "\build.ps1"" -Mode app", 0, False
