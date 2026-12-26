; "Open with" in the Explorer, for the user or the machine, as the app is installed (SHELL_CONTEXT).
; It only adds Manga Shelf to the list of each kind of file. The program that opens such a file now is a value of its own
; in the registry: it is neither read nor written here. electron-builder's own "fileAssociations" would replace it.

!define OPEN_WITH_ID "MangaShelf.File"
; A finished translation (docs/translation-files.md) is a kind of file of the app itself: no other program opens it, so a double click does.
!define TRANSLATION_ID "MangaShelf.Translation"
!define TRANSLATION_KIND ".mangatranslation"

; The kinds of files the app reads (src/shared/scan-rules.ts), each given to the macro ACTION.
!macro forEachKind ACTION
  !insertmacro ${ACTION} ".cbz"
  !insertmacro ${ACTION} ".cbr"
  !insertmacro ${ACTION} ".cb7"
  !insertmacro ${ACTION} ".cbt"
  !insertmacro ${ACTION} ".zip"
  !insertmacro ${ACTION} ".rar"
  !insertmacro ${ACTION} ".7z"
  !insertmacro ${ACTION} ".tar"
  !insertmacro ${ACTION} ".pdf"
  !insertmacro ${ACTION} ".epub"
  !insertmacro ${ACTION} ".txt"
!macroend

!macro offerFor KIND
  WriteRegStr SHELL_CONTEXT "Software\Classes\${KIND}\OpenWithProgids" "${OPEN_WITH_ID}" ""
!macroend

; "/ifempty" only asks for keys inside: a key that holds the value of another program would be deleted with it.
!macro deleteBareKey KEY
  ClearErrors
  EnumRegValue $0 SHELL_CONTEXT "${KEY}" 0
  ${If} ${Errors}
    DeleteRegKey /ifempty SHELL_CONTEXT "${KEY}"
  ${EndIf}
!macroend

!macro takeBackFor KIND
  DeleteRegValue SHELL_CONTEXT "Software\Classes\${KIND}\OpenWithProgids" "${OPEN_WITH_ID}"
  !insertmacro deleteBareKey "Software\Classes\${KIND}\OpenWithProgids"
  !insertmacro deleteBareKey "Software\Classes\${KIND}"
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\${OPEN_WITH_ID}\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro forEachKind offerFor
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TRANSLATION_ID}" "" "Translation of Manga Shelf"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TRANSLATION_ID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TRANSLATION_ID}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TRANSLATION_KIND}" "" "${TRANSLATION_ID}"
  ; The Explorer reads its lists anew.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; An update goes through here too. The new version adds its entries again.
!macro customUnInstall
  Push $0
  !insertmacro forEachKind takeBackFor
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${OPEN_WITH_ID}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\${TRANSLATION_KIND}" ""
  !insertmacro deleteBareKey "Software\Classes\${TRANSLATION_KIND}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${TRANSLATION_ID}"
  ClearErrors
  Pop $0
!macroend
