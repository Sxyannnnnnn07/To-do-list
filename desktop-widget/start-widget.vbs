Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = scriptDir & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(electronExe) Then
  WshShell.Run """" & electronExe & """ """ & scriptDir & """", 1, False
Else
  MsgBox "ไม่พบ Electron กรุณารัน npm install ในโฟลเดอร์ desktop-widget ก่อน", vbExclamation, "To Do List Widget"
End If
