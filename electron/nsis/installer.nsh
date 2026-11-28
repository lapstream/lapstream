; Custom steps for electron-builder's NSIS installer (package.json "build.nsis.include").

; After the app itself is removed: deletes the installer's own copy, then asks whether to delete the
; app's data folder (No is the default). Nothing here runs on an upgrade, which uninstalls the old
; version with --updated.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Every install copies itself here for electron-updater, which this app does not use, and
    ; electron-builder's uninstaller never removes it (~110 MB). RMDir without /r only removes an
    ; empty folder.
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    ${GetParent} "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" $R0
    RMDir "$R0"

    ; Not asked on a scripted /S uninstall, where nobody is there to answer. The one-click
    ; uninstaller always runs silent, and a MessageBox shows regardless, so a real /S has to be
    ; read from the command line. electron-builder's deleteAppDataOnUninstall would not ask at all.
    ${GetParameters} $R0
    ClearErrors
    ${GetOptionsS} $R0 "/S" $R1
    ; Electron's userData folder is named after package.json "name", which is APP_PACKAGE_NAME.
    ${if} ${Errors}
    ${andIf} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\*.*"
      ${if} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2|MB_TOPMOST "Lapstream has been removed, but its data is still on this computer:$\r$\n$\r$\n$APPDATA\${APP_PACKAGE_NAME}$\r$\n$\r$\nIt holds the database, settings, headshots, team logos, overlay styles, race recordings and the log.$\r$\n$\r$\nDelete it as well? Choose No to keep it, for example to back it up or to reinstall later." IDYES`
        RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
      ${endIf}
    ${endIf}
  ${endIf}
!macroend
