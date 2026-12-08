; Removes the per-user folder and drive registration on uninstall, when it
; still points at the copy being removed. Other shell verbs under those keys
; are left in place.

!macro NSIS_HOOK_PREUNINSTALL
  Push $0
  Push $1
  StrCpy $1 '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  !insertmacro ClearDefaultExplorerClass "Software\Classes\Directory"
  !insertmacro ClearDefaultExplorerClass "Software\Classes\Drive"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  Pop $1
  Pop $0
!macroend

!macro ClearDefaultExplorerClass ClassPath
  ClearErrors
  ReadRegStr $0 HKCU "${ClassPath}\shell\open\command" ""
  ${IfNot} ${Errors}
    ${If} $0 == $1
      DeleteRegKey HKCU "${ClassPath}\shell\open"
      ClearErrors
      ReadRegStr $0 HKCU "${ClassPath}\shell" ""
      ${IfNot} ${Errors}
        ${If} $0 == "open"
          DeleteRegValue HKCU "${ClassPath}\shell" ""
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
