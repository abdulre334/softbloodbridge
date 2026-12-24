; SoftBloodBridge installer. Installs for the current Windows user, so no administrator rights are needed.
; Built by scripts/package.mjs, which passes VERSION, SOURCE and OUTPUT.
Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh
!include FileFunc.nsh
!include WordFunc.nsh

!define NAME "SoftBloodBridge"
!define PUBLISHER "ARSoft Labs"
!define APPID "org.softbloodbridge.desktop"
!define EXE "SoftBloodBridge.exe"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
!define SETTINGS "Software\${NAME}"
; Records, backups and logs live here, never in the program folder.
!define DATA "$LOCALAPPDATA\${APPID}"
!define WEBVIEW "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "${NAME}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
InstallDirRegKey HKCU "${SETTINGS}" "InstallDir"
RequestExecutionLevel user
ManifestDPIAware true
ShowInstDetails nevershow
ShowUninstDetails nevershow
BrandingText "${NAME} ${VERSION}"

VIProductVersion "${VERSION4}"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME} Setup"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "LegalCopyright" "MIT License"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "header.bmp"
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_HEADERIMAGE_UNBITMAP_STRETCH AspectFitHeight
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_SMALLDESC

!define MUI_WELCOMEPAGE_TEXT "$(Welcome)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\..\LICENSE"
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckFolder
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Spanish"

!macro Text KEY EN ES
  LangString ${KEY} ${LANG_ENGLISH} "${EN}"
  LangString ${KEY} ${LANG_SPANISH} "${ES}"
!macroend
!insertmacro Text Welcome "This installs ${NAME} ${VERSION} for your Windows account. Administrator rights are not needed.$\r$\n$\r$\nYour records are kept in a separate folder. Installing a new version never replaces them.$\r$\n$\r$\n${NAME} is an administrative tool, not a certified medical device." "Se instalará ${NAME} ${VERSION} para su cuenta de Windows. No se necesitan permisos de administrador.$\r$\n$\r$\nSus registros se guardan en una carpeta aparte. Instalar una versión nueva nunca los reemplaza.$\r$\n$\r$\n${NAME} es una herramienta administrativa, no un dispositivo médico certificado."
!insertmacro Text OldWindows "${NAME} needs 64-bit Windows 10 or Windows 11." "${NAME} necesita Windows 10 o Windows 11 de 64 bits."
!insertmacro Text Running "${NAME} is open. Close it, then choose Retry." "${NAME} está abierto. Ciérrelo y elija Reintentar."
!insertmacro Text NoWrite "This folder cannot be written to without administrator rights. Choose another folder." "No se puede escribir en esta carpeta sin permisos de administrador. Elija otra."
!insertmacro Text DataFolder "This folder holds your records. Choose another folder for the program." "Esta carpeta contiene sus registros. Elija otra para el programa."
!insertmacro Text Older "A newer version ($0) is already installed. An older version may not be able to open its records.$\r$\n$\r$\nInstall ${VERSION} anyway?" "Ya está instalada una versión más nueva ($0). Es posible que una versión anterior no pueda abrir sus registros.$\r$\n$\r$\n¿Instalar ${VERSION} de todos modos?"
!insertmacro Text NeedWebView "Windows needs the free Microsoft Edge WebView2 Runtime to show this program, and it is missing on this computer.$\r$\n$\r$\nInstall it now? This downloads it from Microsoft." "Windows necesita el componente gratuito Microsoft Edge WebView2 Runtime para mostrar este programa, y falta en este equipo.$\r$\n$\r$\n¿Instalarlo ahora? Se descarga de Microsoft."
!insertmacro Text NoWebView "The Microsoft Edge WebView2 Runtime is missing on this computer. ${NAME} is installed but cannot open its window until you install it.$\r$\n$\r$\nSearch for $\"WebView2 Runtime$\" on microsoft.com and install the Evergreen version. It is free." "Falta Microsoft Edge WebView2 Runtime en este equipo. ${NAME} está instalado, pero no podrá abrir su ventana hasta que lo instale.$\r$\n$\r$\nBusque $\"WebView2 Runtime$\" en microsoft.com e instale la versión Evergreen. Es gratuito."
!insertmacro Text SecMain "${NAME} (required)" "${NAME} (obligatorio)"
!insertmacro Text SecMainInfo "The program and its Start menu entry." "El programa y su acceso en el menú Inicio."
!insertmacro Text SecDesktop "Desktop shortcut" "Acceso directo en el escritorio"
!insertmacro Text SecDesktopInfo "Puts an icon on your desktop." "Pone un icono en su escritorio."
!insertmacro Text AskData "The program will be removed. Your records and backups stay on this computer.$\r$\n$\r$\nDo you want to delete the records and backups too?$\r$\n$\r$\n${DATA}" "Se quitará el programa. Sus registros y copias de seguridad permanecen en este equipo.$\r$\n$\r$\n¿Quiere eliminar también los registros y las copias?$\r$\n$\r$\n${DATA}"
!insertmacro Text SureData "This permanently deletes every donor, patient, stock and laboratory record on this computer. It cannot be undone.$\r$\n$\r$\nDelete all records?" "Esto elimina de forma permanente todos los registros de donantes, pacientes, existencias y laboratorio de este equipo. No se puede deshacer.$\r$\n$\r$\n¿Eliminar todos los registros?"

; Asks until the program file is free to be replaced or removed.
!macro WaitUntilClosed
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $1 "$INSTDIR\${EXE}" a
    ${IfNot} ${Errors}
      FileClose $1
      ${ExitDo}
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(Running)" /SD IDCANCEL IDRETRY +3
    SetErrorLevel 5
    Quit
  ${Loop}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "$(OldWindows)" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
  ReadRegStr $0 HKCU "${SETTINGS}" "Version"
  ${If} $0 != ""
    ${VersionCompare} "$0" "${VERSION}" $1
    ${If} $1 == 1
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(Older)" /SD IDNO IDYES +3
      SetErrorLevel 4
      Quit
    ${EndIf}
  ${EndIf}
FunctionEnd

Function CheckFolder
  ${If} "$INSTDIR" == "${DATA}"
    MessageBox MB_ICONEXCLAMATION "$(DataFolder)"
    Abort
  ${EndIf}
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $0 "$INSTDIR"
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION "$(NoWrite)"
    Abort
  ${EndIf}
  Delete $0
FunctionEnd

Section "$(SecMain)" Main
  SectionIn RO
  !insertmacro WaitUntilClosed
  SetOutPath "$INSTDIR"
  ClearErrors
  File "${SOURCE}\${EXE}"
  !ifdef LOADER
    File "${SOURCE}\WebView2Loader.dll"
  !endif
  File "/oname=LICENSE.txt" "..\..\LICENSE"
  File "/oname=THIRD-PARTY-LICENSES.txt" "..\THIRD-PARTY-LICENSES.txt"
  File "/oname=icon.ico" "..\src-tauri\icons\icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "$(NoWrite)" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "${SETTINGS}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${SETTINGS}" "Version" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" $0
  ; Name and picture for Windows notifications.
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${APPID}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${APPID}" "IconUri" "$INSTDIR\icon.ico"

  ; Windows 11 and up-to-date Windows 10 already have WebView2.
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\${WEBVIEW}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    !if /FileExists "MicrosoftEdgeWebview2Setup.exe"
      MessageBox MB_YESNO|MB_ICONQUESTION "$(NeedWebView)" /SD IDNO IDNO skip
      InitPluginsDir
      File "/oname=$PLUGINSDIR\webview2.exe" "MicrosoftEdgeWebview2Setup.exe"
      ExecWait '"$PLUGINSDIR\webview2.exe" /install' $1
      ${If} $1 != 0
        MessageBox MB_ICONEXCLAMATION "$(NoWebView)" /SD IDOK
      ${EndIf}
      skip:
    !else
      MessageBox MB_ICONEXCLAMATION "$(NoWebView)" /SD IDOK
    !endif
  ${EndIf}
SectionEnd

Section /o "$(SecDesktop)" Desktop
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Main} "$(SecMainInfo)"
  !insertmacro MUI_DESCRIPTION_TEXT ${Desktop} "$(SecDesktopInfo)"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  !insertmacro WaitUntilClosed
  ; Only the files that this installer wrote, so a wrongly chosen folder is never emptied.
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD-PARTY-LICENSES.txt"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  DeleteRegKey HKCU "${SETTINGS}"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\${APPID}"
  ; Records stay unless the person says so twice. A silent uninstall always keeps them.
  ${If} ${FileExists} "${DATA}\*.*"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(AskData)" /SD IDNO IDNO keep
    MessageBox MB_YESNO|MB_ICONSTOP|MB_DEFBUTTON2 "$(SureData)" /SD IDNO IDNO keep
    RMDir /r "${DATA}"
    keep:
  ${EndIf}
SectionEnd
