; Per-user installer of tabgate. It needs no administrator rights.
; Build: makensis /DVERSION=1.2.3 /DSOURCE=<portable folder> /DOUTFILE=<file> tabgate.nsi

Unicode true
!include "MUI2.nsh"

!ifndef VERSION
  !error "Give the version with /DVERSION=1.2.3"
!endif
!ifndef SOURCE
  !error "Give the portable folder with /DSOURCE=<folder>"
!endif
!ifndef OUTFILE
  !define OUTFILE "tabgate-Setup-${VERSION}.exe"
!endif

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\tabgate"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define SCHEME_KEY "Software\Classes\tabgate"
; Through conhost, so that no console window shows.
!define HEADLESS '"$SYSDIR\conhost.exe" --headless "$INSTDIR\node.exe" "$INSTDIR\app\tabgate.js"'

Name "tabgate"
OutFile "${OUTFILE}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\tabgate"

!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; A running tabgate would keep its files from being replaced or removed.
!macro StopTabgate
  IfFileExists "$INSTDIR\app\tabgate.js" 0 +3
    nsExec::Exec '"$INSTDIR\node.exe" "$INSTDIR\app\tabgate.js" stop'
    Pop $0
!macroend

Section "Install"
  !insertmacro StopTabgate
  ; Only folders of tabgate, so that nothing of an older version stays.
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\extension"
  RMDir /r "$INSTDIR\licenses"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; The program edits PATH, because NSIS cuts a long one off.
  nsExec::Exec '"$INSTDIR\node.exe" "$INSTDIR\app\tabgate.js" path add'
  Pop $0
  StrCmp $0 "0" +2
    DetailPrint "tabgate could not be added to your PATH. Use $INSTDIR\tabgate.cmd."

  CreateShortcut "$SMPROGRAMS\tabgate.lnk" "$SYSDIR\conhost.exe" \
    '--headless "$INSTDIR\node.exe" "$INSTDIR\app\tabgate.js" open' "$INSTDIR\node.exe"

  WriteRegStr HKCU "${SCHEME_KEY}" "" "URL:tabgate"
  WriteRegStr HKCU "${SCHEME_KEY}" "URL Protocol" ""
  WriteRegStr HKCU "${SCHEME_KEY}\shell\open\command" "" '${HEADLESS} url "%1"'

  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "tabgate"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro StopTabgate
  nsExec::Exec '"$INSTDIR\node.exe" "$INSTDIR\app\tabgate.js" path remove'
  Pop $0
  DeleteRegValue HKCU "${RUN_KEY}" "tabgate"
  DeleteRegKey HKCU "${SCHEME_KEY}"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  Delete "$SMPROGRAMS\tabgate.lnk"

  ; Only what was installed, in case the person chose a folder with other files.
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\extension"
  RMDir /r "$INSTDIR\licenses"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\tabgate.cmd"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  ; The data stays unless the person says otherwise, also in a silent uninstall.
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Also delete the data of tabgate (connected programs, settings)?" \
    /SD IDNO IDNO keep
    RMDir /r "$APPDATA\tabgate"
  keep:
SectionEnd
