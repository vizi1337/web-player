; WEB Desktop Music Player — Native Windows Installer (NSIS 3 Unicode)
; Per-user install into %LOCALAPPDATA%\Programs\WEB (zero UAC prompt, preserves data\ on upgrade).

Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "0.3.0"
!endif
!ifndef SRCDIR
  !define SRCDIR "..\dist\WEB-portable"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\dist\WEB-Setup-${VERSION}.exe"
!endif
!ifndef ICONFILE
  !define ICONFILE "..\src-tauri\icons\icon.ico"
!endif

!define APP_NAME "WEB"
!define APP_FULL_NAME "WEB Music Player"
!define APP_PUBLISHER "WEB"
!define APP_EXE "WEB.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\WEB"

Name "${APP_NAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\WEB"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails nevershow
ShowUninstDetails nevershow

; Version metadata on Setup.exe
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_FULL_NAME}"
VIAddVersionKey "FileDescription" "${APP_FULL_NAME} Installer"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "WEB Music Player"

; Modern UI configuration
!define MUI_ABORTWARNING
!define MUI_ICON "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"

!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"

; Stop running WEB.exe and only the bundled node.exe running from $INSTDIR
Function StopRunningWeb
  nsExec::ExecToStack 'taskkill /F /IM WEB.exe'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -WindowStyle Hidden -Command "Get-CimInstance Win32_Process -Filter \"Name=''node.exe''\" | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith(''$INSTDIR'', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  Pop $0
  Pop $1
  Sleep 450
FunctionEnd

Function un.StopRunningWeb
  nsExec::ExecToStack 'taskkill /F /IM WEB.exe'
  Pop $0
  Pop $1
  nsExec::ExecToStack 'powershell -NoProfile -NonInteractive -WindowStyle Hidden -Command "Get-CimInstance Win32_Process -Filter \"Name=''node.exe''\" | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith(''$INSTDIR'', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  Pop $0
  Pop $1
  Sleep 450
FunctionEnd

Section "WEB (основные файлы)" SecCore
  SectionIn RO

  Call StopRunningWeb

  SetOutPath "$INSTDIR"

  ; Clean old code folders on upgrade without touching user data or cache directories
  RMDir /r "$INSTDIR\lib"
  RMDir /r "$INSTDIR\public"
  RMDir /r "$INSTDIR\node_modules"
  RMDir /r "$INSTDIR\bin"

  ; Core files
  File "${SRCDIR}\WEB.exe"
  File "${SRCDIR}\server.js"
  File "${SRCDIR}\package.json"
  File /nonfatal "${SRCDIR}\package-lock.json"
  File /nonfatal "${SRCDIR}\README.txt"

  ; Bundled runtimes & app code
  SetOutPath "$INSTDIR\bin"
  File /r "${SRCDIR}\bin\*.*"

  SetOutPath "$INSTDIR\lib"
  File /r "${SRCDIR}\lib\*.*"

  SetOutPath "$INSTDIR\public"
  File /r "${SRCDIR}\public\*.*"

  SetOutPath "$INSTDIR\node_modules"
  File /r "${SRCDIR}\node_modules\*.*"

  ; Ensure user data & cache directories exist (never overwrite existing data!)
  CreateDirectory "$INSTDIR\data"
  CreateDirectory "$INSTDIR\cache"

  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Start Menu shortcuts
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\Удалить ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0

  ; Desktop shortcut
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  ; Add/Remove Programs registration (HKCU, zero admin needed)
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_FULL_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0

  ; If launched with /S (silent auto-update), restart WEB automatically
  IfSilent 0 +2
    Exec '"$INSTDIR\${APP_EXE}"'
SectionEnd

Section "Uninstall"
  Call un.StopRunningWeb

  ; Remove shortcuts
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"

  ; Remove app binaries, runtime, code, and temporary cache
  Delete "$INSTDIR\WEB.exe"
  Delete "$INSTDIR\server.js"
  Delete "$INSTDIR\package.json"
  Delete "$INSTDIR\package-lock.json"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\bin"
  RMDir /r "$INSTDIR\lib"
  RMDir /r "$INSTDIR\public"
  RMDir /r "$INSTDIR\node_modules"
  RMDir /r "$INSTDIR\cache"

  ; Ask user before deleting personal library (likes, playlists, offline tracks)
  IfSilent keep_data
  IfFileExists "$INSTDIR\data\*.*" 0 remove_root
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Удалить также сохранённую библиотеку (лайки, плейлисты, настройки и офлайн-треки)?" IDYES delete_data IDNO keep_data

delete_data:
  RMDir /r "$INSTDIR\data"
  Goto remove_root

keep_data:
  ; Keep $INSTDIR\data untouched

remove_root:
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
SectionEnd
