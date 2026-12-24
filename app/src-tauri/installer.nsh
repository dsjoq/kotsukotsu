; The app keeps running in the tray, where its files can't be replaced or removed, so it
; is closed first. Nothing is lost: the progress is saved after every answer.
!macro CLOSE_APP FILE
  nsExec::Exec 'taskkill /F /IM ${FILE}'
  Pop $R9 ; 0 if it was running
  ${If} $R9 == 0
    Sleep 1000 ; until its files are released
  ${EndIf}
!macroend

; Up to version 1.7 the app was called Kanji Daily, which Windows sees as another program.
; Installing removes that one and keeps "Start with Windows" if it was on. The progress
; stays where it is, since its folder depends on the identifier, which hasn't changed.
!define OLD_NAME "Kanji Daily"
!define OLD_FILE "kanji-daily.exe"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

!macro NSIS_HOOK_PREINSTALL
  !insertmacro CLOSE_APP "${MAINBINARYNAME}.exe"

  Var /GLOBAL OldAutostart
  Var /GLOBAL OldUninstaller
  Var /GLOBAL OldFolder
  ReadRegStr $OldAutostart HKCU "${RUN_KEY}" "${OLD_NAME}"
  ReadRegStr $OldUninstaller HKCU "${WINDOWSUNINSTKEY}\${OLD_NAME}" "UninstallString"
  ${If} $OldUninstaller != ""
    DetailPrint "Removing ${OLD_NAME}, the old name of ${PRODUCTNAME}"
    !insertmacro CLOSE_APP "${OLD_FILE}"
    StrCpy $OldFolder $OldUninstaller -1 1 ; without the quotes
    ${GetParent} $OldFolder $OldFolder
    ; _? makes it run in place, so that ExecWait really waits for it
    ExecWait '$OldUninstaller /S _?=$OldFolder'
    Delete "$OldFolder\${OLD_FILE}"
    Delete "$OldFolder\uninstall.exe"
    RMDir "$OldFolder"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OldAutostart != ""
    WriteRegStr HKCU "${RUN_KEY}" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe" --hidden'
    DeleteRegValue HKCU "${RUN_KEY}" "${OLD_NAME}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CLOSE_APP "${MAINBINARYNAME}.exe"
!macroend
