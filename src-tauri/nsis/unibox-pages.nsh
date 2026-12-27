; Stránky, texty a kreslení instalátoru HubGetu (nastavení a makra viz unibox-ui.nsh).
; Vkládá ho šablona installer.nsi po jazycích – proměnné stránek Modern UI
; už v tu chvíli existují.

; ── Texty ────────────────────────────────────────────────────────────────

!macro HUBGET_STRING NAME CZECH ENGLISH
  LangString ${NAME} ${LANG_CZECH} `${CZECH}`
  LangString ${NAME} ${LANG_ENGLISH} `${ENGLISH}`
!macroend

!insertmacro HUBGET_STRING hubgetCaption "Instalace HubGetu" "HubGet setup"
!insertmacro HUBGET_STRING hubgetUnCaption "Odinstalace HubGetu" "Uninstall HubGet"

!insertmacro HUBGET_STRING hubgetContinue "Pokračovat" "Continue"
!insertmacro HUBGET_STRING hubgetCancel "Zrušit" "Cancel"
!insertmacro HUBGET_STRING hubgetBack "Zpět" "Back"
!insertmacro HUBGET_STRING hubgetClose "Zavřít" "Close"
!insertmacro HUBGET_STRING hubgetDetails "Podrobnosti" "Details"

!insertmacro HUBGET_STRING hubgetWelcomeTitle "Obchod s aplikacemi pro Windows" "An app store for Windows"
!insertmacro HUBGET_STRING hubgetWelcomeText "Přes 25 000 aplikací z WinGetu, Chocolatey a Scoopu na jednom místě, bez reklam a přibalených programů" "Over 25,000 apps from WinGet, Chocolatey and Scoop in one place, with no ads or bundled programs"
!insertmacro HUBGET_STRING hubgetVersion "Verze" "Version"
!insertmacro HUBGET_STRING hubgetSize "Velikost" "Size"
!insertmacro HUBGET_STRING hubgetLicenseLabel "Licence" "License"
!insertmacro HUBGET_STRING hubgetAdmin "Práva správce" "Admin rights"
!insertmacro HUBGET_STRING hubgetAdminNo "Nepotřebuje" "Not needed"
!insertmacro HUBGET_STRING hubgetChange "Změnit" "Change"
!insertmacro HUBGET_STRING hubgetFolder "Kam HubGet nainstalovat" "Where to install HubGet"
!insertmacro HUBGET_STRING hubgetFolderDenied "Do této složky nejde zapisovat. Vyberte prosím jinou." "This folder can't be written to. Please choose another one."
!insertmacro HUBGET_STRING hubgetFolderFull "Na tomto disku není dost volného místa. Vyberte prosím jiný." "There isn't enough free space on this drive. Please choose another one."
!insertmacro HUBGET_STRING hubgetFolderLong "Cesta k této složce je moc dlouhá. Vyberte prosím kratší." "The path to this folder is too long. Please choose a shorter one."
!insertmacro HUBGET_STRING hubgetDriveMissing "Disk $0 není připojený. Vyberte prosím jinou složku." "Drive $0 isn't connected. Please choose another folder."
!insertmacro HUBGET_STRING hubgetDriveFull "Na disku $0 není dost volného místa." "There isn't enough free space on drive $0."

!insertmacro HUBGET_STRING hubgetPrivacyTitle "Soukromí a licence" "Privacy and license"
!insertmacro HUBGET_STRING hubgetPrivacyText "Co HubGet posílá po síti a za jakých podmínek ho používáte" "What HubGet sends over the network and the terms you use it under"
!insertmacro HUBGET_STRING hubgetAgree "Souhlasím" "I agree"
!insertmacro HUBGET_STRING hubgetAgreeInstall "Souhlasím a nainstalovat" "Agree and install"
!insertmacro HUBGET_STRING hubgetAgreeUpdate "Souhlasím a aktualizovat" "Agree and update"

!insertmacro HUBGET_STRING hubgetSameTitle "HubGet ${VERSION} už máte" "You already have HubGet ${VERSION}"
!insertmacro HUBGET_STRING hubgetSameText "Nová instalace opraví poškozené soubory, nastavení a přihlášení zůstanou" "Installing again repairs damaged files and keeps your settings and sign-in"
!insertmacro HUBGET_STRING hubgetReinstall "Nainstalovat znovu" "Install again"
!insertmacro HUBGET_STRING hubgetNewerTitle "Máte novější HubGet $HubGet.Installed" "You have a newer HubGet $HubGet.Installed"
!insertmacro HUBGET_STRING hubgetNewerText "Instalace starší verze ${VERSION} se nedoporučuje. Když ji přesto chcete, nejdřív odinstalujte tu současnou." "Installing the older version ${VERSION} isn't recommended. If you still want it, uninstall the current one first."
!insertmacro HUBGET_STRING hubgetNewerUninstall "Odinstalovat a pokračovat" "Uninstall and continue"
!insertmacro HUBGET_STRING hubgetNewerKeep "Nainstalovat bez odinstalace" "Install without uninstalling"
!insertmacro HUBGET_STRING hubgetMsiTitle "HubGet už máte z balíčku MSI" "HubGet is already installed from an MSI package"
!insertmacro HUBGET_STRING hubgetMsiText "Nejdřív se odebere instalace z balíčku MSI, pak se nainstaluje verze ${VERSION}" "The MSI installation is removed first, then version ${VERSION} is installed"

!insertmacro HUBGET_STRING hubgetInstalling "Instaluje se HubGet" "Installing HubGet"
!insertmacro HUBGET_STRING hubgetInstallingText "Zabere to jen chvíli" "This takes just a moment"
!insertmacro HUBGET_STRING hubgetUpdating "Aktualizuje se HubGet" "Updating HubGet"
!insertmacro HUBGET_STRING hubgetUpdatingText "Nastavení a přihlášení zůstanou" "Your settings and sign-in stay as they are"
!insertmacro HUBGET_STRING hubgetFailed "Instalace se nedokončila" "Installation didn't finish"
!insertmacro HUBGET_STRING hubgetFailedText "Co se stalo, ukáže tlačítko Podrobnosti" "Select Details to see what happened"
!insertmacro HUBGET_STRING hubgetInstalled "HubGet je nainstalovaný" "HubGet is installed"
!insertmacro HUBGET_STRING hubgetInstalledText "Najdete ho v nabídce Start" "You'll find it in the Start menu"
!insertmacro HUBGET_STRING hubgetUpdated "HubGet je aktualizovaný" "HubGet is updated"
!insertmacro HUBGET_STRING hubgetUpdatedText "Máte verzi ${VERSION}" "You have version ${VERSION}"
!insertmacro HUBGET_STRING hubgetOpen "Otevřít HubGet" "Open HubGet"

!insertmacro HUBGET_STRING hubgetUnTitle "Odinstalovat HubGet" "Uninstall HubGet"
!insertmacro HUBGET_STRING hubgetUnText "Aplikace, které jste přes něj nainstalovali, v počítači zůstanou" "Apps you installed with it stay on your PC"
!insertmacro HUBGET_STRING hubgetUnData "Smazat i nastavení, přihlášení a historii" "Also delete settings, sign-in and history"
!insertmacro HUBGET_STRING hubgetUninstall "Odinstalovat" "Uninstall"
!insertmacro HUBGET_STRING hubgetUninstalling "Odinstaluje se HubGet" "Uninstalling HubGet"
!insertmacro HUBGET_STRING hubgetUninstalled "HubGet je odinstalovaný" "HubGet is uninstalled"
!insertmacro HUBGET_STRING hubgetUninstalledText "Okno můžete zavřít" "You can close this window"
!insertmacro HUBGET_STRING hubgetUnFailed "Odinstalace se nedokončila" "Uninstall didn't finish"

; Soukromí a licence v jazyce instalátoru (scripts/installer-license.mjs)
LicenseLangString hubgetLicense ${LANG_CZECH} "${UNIBOX_NSIS_DIR}\..\installer\license-cs.rtf"
LicenseLangString hubgetLicense ${LANG_ENGLISH} "${UNIBOX_NSIS_DIR}\..\installer\license-en.rtf"

; Velikost na úvodní stránce v MB
!define /math HUBGET_SIZE_KB ${ESTIMATEDSIZE} + 512
!define /math HUBGET_SIZE_MB ${HUBGET_SIZE_KB} / 1024

; ── Okno a kreslení (instalátor i odinstalátor) ──────────────────────────

; Stránka: banner (1 = ano), nadpis a text pod ním; vnitřní dialog přes celé okno, ale pod
; tlačítky, nadpisem a bannerem (WS_CLIPSIBLINGS – nepřekreslí je)
!macro HUBGET_PAGE BANNER TITLE TEXT
  !if ${BANNER} = 1
    ShowWindow $mui.Header.Image ${SW_SHOW}
    !insertmacro HUBGET_MOVE $mui.Header.Text ${HUBGET_PAD} 190 504 30
    !insertmacro HUBGET_MOVE $mui.Header.SubText ${HUBGET_PAD} 222 472 40
  !else
    ShowWindow $mui.Header.Image ${SW_HIDE}
    !insertmacro HUBGET_MOVE $mui.Header.Text 80 16 448 28
    !insertmacro HUBGET_MOVE $mui.Header.SubText 80 44 448 20
  !endif
  SendMessage $mui.Header.Text ${WM_SETTEXT} 0 "STR:${TITLE}"
  SendMessage $mui.Header.SubText ${WM_SETTEXT} 0 "STR:${TEXT}"
  System::Call "user32::GetWindowLong(p $HubGet.Dialog, i -16) i .s"
  Pop $HubGet.X
  IntOp $HubGet.X $HubGet.X | ${WS_CLIPSIBLINGS}
  System::Call "user32::SetWindowLong(p $HubGet.Dialog, i -16, i $HubGet.X)"
  !insertmacro HUBGET_RECT 0 0 ${HUBGET_W} ${HUBGET_H}
  System::Call "user32::SetWindowPos(p $HubGet.Dialog, p 1, i 0, i 0, i $HubGet.W, i $HubGet.H, i 0x10)"
  !insertmacro HUBGET_COLORS $HubGet.Dialog INK BG
!macroend

; Tlačítko $HubGet.Hwnd: hlavní (1) nebo tiché (0), u pravého okraje $HubGet.X, nebo od levého
!macro HUBGET_BUTTON UN HWND TEXT MAIN EDGE
  StrCpy $HubGet.Hwnd ${HWND}
  StrCpy $HubGet.Text "${TEXT}"
  StrCpy $HubGet.Main ${MAIN}
  StrCpy $HubGet.Edge ${EDGE}
  Call ${UN}HubGet.PaintButton
!macroend

; Tlačítka dole: hlavní vpravo, vedlejší vedle něj a Zpět vlevo (prázdný text = skryté)
!macro HUBGET_BUTTONS UN NEXT CANCEL BACK
  !insertmacro HUBGET_RECT 528 0 8 0
  !if "${NEXT}" == ""
    ShowWindow $HubGet.Next ${SW_HIDE}
  !else
    !insertmacro HUBGET_BUTTON "${UN}" $HubGet.Next "${NEXT}" 1 right
    !insertmacro HUBGET_PX $HubGet.W 8
    IntOp $HubGet.X $HubGet.X - $HubGet.W
  !endif
  !if "${CANCEL}" == ""
    ShowWindow $HubGet.Cancel ${SW_HIDE}
  !else
    !insertmacro HUBGET_BUTTON "${UN}" $HubGet.Cancel "${CANCEL}" 0 right
  !endif
  !if "${BACK}" == ""
    ; I mimo okno – po nepovedené instalaci ho NSIS znovu ukáže
    ShowWindow $HubGet.Back ${SW_HIDE}
    !insertmacro HUBGET_MOVE $HubGet.Back -600 ${HUBGET_BUTTON_Y} 88 ${HUBGET_BUTTON_H}
  !else
    !insertmacro HUBGET_PX $HubGet.X ${HUBGET_PAD}
    !insertmacro HUBGET_BUTTON "${UN}" $HubGet.Back "${BACK}" 0 left
  !endif
!macroend

!macro HUBGET_FONT OUT PX WEIGHT UNDERLINE FACE
  !insertmacro HUBGET_PX $HubGet.H ${PX}
  System::Call 'gdi32::CreateFontW(i -$HubGet.H, i 0, i 0, i 0, i ${WEIGHT}, i 0, i ${UNDERLINE}, i 0, i 1, i 0, i 0, i 5, i 0, w "${FACE}") p .s'
  Pop ${OUT}
!macroend

!macro HUBGET_HIDE ID
  GetDlgItem $HubGet.Hwnd $HWNDPARENT ${ID}
  ShowWindow $HubGet.Hwnd ${SW_HIDE}
!macroend

!macro UNIBOX_FUNCTIONS UN

  ; Šířka textu $HubGet.Text písmem ze zásobníku → $HubGet.W
  Function ${UN}HubGet.Measure
    Exch $0 ; písmo
    Push $1
    Push $2
    Push $3
    StrLen $3 $HubGet.Text
    System::Call "user32::GetDC(p $HWNDPARENT) p .r1"
    System::Call "gdi32::SelectObject(p r1, p r0) p .r2"
    System::Call "*(i 0, i 0) p .r0"
    System::Call 'gdi32::GetTextExtentPoint32W(p r1, w "$HubGet.Text", i r3, p r0)'
    System::Call "*$0(i .s)"
    Pop $HubGet.W
    System::Free $0
    System::Call "gdi32::SelectObject(p r1, p r2)"
    System::Call "user32::ReleaseDC(p $HWNDPARENT, p r1)"
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Banner (poměr stran má stejný jako prvek) kvalitně zmenšený (HALFTONE) přesně na velikost
  ; prvku $HubGet.Hwnd – ostrý při jakémkoli zvětšení obrazovky. Cesta k obrázku v $HubGet.Text.
  Function ${UN}HubGet.SmoothImage
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6
    Push $7
    Push $8
    Push $9
    System::Call 'user32::LoadImageW(p 0, w "$HubGet.Text", i 0, i 0, i 0, i 0x2010) p .r3'
    ${If} $3 <> 0
      ; Rozměry obrázku ($4 × $5)
      System::Call "*(i, i, i, i, i, p) p .r0"
      System::Call "gdi32::GetObjectW(p r3, i 24, p r0)"
      System::Call "*$0(i, i .r4, i .r5)"
      System::Free $0
      System::Call "user32::GetDC(p 0) p .r0"
      System::Call "gdi32::CreateCompatibleDC(p r0) p .r1"
      System::Call "gdi32::CreateCompatibleDC(p r0) p .r2"
      System::Call "gdi32::CreateCompatibleBitmap(p r0, i $HubGet.W, i $HubGet.H) p .r6"
      System::Call "gdi32::SelectObject(p r1, p r3) p .r7"
      System::Call "gdi32::SelectObject(p r2, p r6) p .r8"
      System::Call "gdi32::SetStretchBltMode(p r2, i 4)"
      System::Call "gdi32::SetBrushOrgEx(p r2, i 0, i 0, p 0)"
      System::Call "gdi32::StretchBlt(p r2, i 0, i 0, i $HubGet.W, i $HubGet.H, p r1, i 0, i 0, i r4, i r5, i 0xCC0020)"
      System::Call "gdi32::SelectObject(p r1, p r7)"
      System::Call "gdi32::SelectObject(p r2, p r8)"
      System::Call "gdi32::DeleteDC(p r1)"
      System::Call "gdi32::DeleteDC(p r2)"
      System::Call "user32::ReleaseDC(p 0, p r0)"
      System::Call "gdi32::DeleteObject(p r3)"
      ; STM_SETIMAGE, IMAGE_BITMAP; dosavadní obrázek uvolnit
      SendMessage $HubGet.Hwnd 0x0172 0 $6 $9
      ${If} $9 <> 0
        System::Call "gdi32::DeleteObject(p r9)"
      ${EndIf}
    ${EndIf}
    Pop $9
    Pop $8
    Pop $7
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Zaoblená plocha $HubGet.W × $HubGet.H s textem $HubGet.Text uprostřed. Vstup: $R0 výplň,
  ; $R1 barva textu, $R3 písmo, $R4 zaoblení v px, $R5 vnitřní výplň (prázdná = jen $R0; jinak
  ; vznikne obrys). Kreslí se čtyřikrát větší a zmenší – hladké rohy. Bitmapu vrátí v $R2.
  Function ${UN}HubGet.DrawFill
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6
    Push $7
    Push $8
    IntOp $6 $HubGet.W * 4
    IntOp $7 $HubGet.H * 4
    IntOp $8 $R4 * 8
    System::Call "user32::GetDC(p 0) p .r0"
    System::Call "gdi32::CreateCompatibleDC(p r0) p .r1"
    System::Call "gdi32::CreateCompatibleBitmap(p r0, i r6, i r7) p .r2"
    System::Call "gdi32::SelectObject(p r1, p r2) p .r3"
    ; Pozadí okna v rozích
    System::Call "gdi32::CreateSolidBrush(i $HubGet.RefBg) p .r4"
    System::Call "*(i 0, i 0, i r6, i r7) p .r5"
    System::Call "user32::FillRect(p r1, p r5, p r4)"
    System::Free $5
    System::Call "gdi32::DeleteObject(p r4)"
    ; Zaoblená výplň bez obrysového pera (NULL_PEN)
    System::Call "gdi32::GetStockObject(i 8) p .r4"
    System::Call "gdi32::SelectObject(p r1, p r4)"
    System::Call "gdi32::CreateSolidBrush(i R0) p .r4"
    System::Call "gdi32::SelectObject(p r1, p r4) p .r5"
    IntOp $6 $6 + 1
    IntOp $7 $7 + 1
    System::Call "gdi32::RoundRect(p r1, i 0, i 0, i r6, i r7, i r8, i r8)"
    System::Call "gdi32::SelectObject(p r1, p r5)"
    System::Call "gdi32::DeleteObject(p r4)"
    ${If} $R5 != ""
      Push $9
      !insertmacro HUBGET_PX $9 6 ; 1,5 px ve čtyřnásobném zvětšení
      System::Call "gdi32::CreateSolidBrush(i R5) p .r4"
      System::Call "gdi32::SelectObject(p r1, p r4) p .r5"
      IntOp $6 $6 - $9
      IntOp $7 $7 - $9
      IntOp $8 $8 - $9
      System::Call "gdi32::RoundRect(p r1, i r9, i r9, i r6, i r7, i r8, i r8)"
      System::Call "gdi32::SelectObject(p r1, p r5)"
      System::Call "gdi32::DeleteObject(p r4)"
      Pop $9
    ${EndIf}
    ; Zmenšení a text
    IntOp $6 $HubGet.W * 4
    IntOp $7 $HubGet.H * 4
    System::Call "gdi32::CreateCompatibleDC(p r0) p .r4"
    System::Call "gdi32::CreateCompatibleBitmap(p r0, i $HubGet.W, i $HubGet.H) p .R2"
    System::Call "gdi32::SelectObject(p r4, p R2) p .r5"
    System::Call "gdi32::SetStretchBltMode(p r4, i 4)"
    System::Call "gdi32::SetBrushOrgEx(p r4, i 0, i 0, p 0)"
    System::Call "gdi32::StretchBlt(p r4, i 0, i 0, i $HubGet.W, i $HubGet.H, p r1, i 0, i 0, i r6, i r7, i 0xCC0020)"
    System::Call "gdi32::SelectObject(p r1, p r3)"
    System::Call "gdi32::DeleteObject(p r2)"
    System::Call "gdi32::DeleteDC(p r1)"
    ${If} $HubGet.Text != ""
      System::Call "gdi32::SelectObject(p r4, p R3) p .r1"
      System::Call "gdi32::SetBkMode(p r4, i 1)"
      System::Call "gdi32::SetTextColor(p r4, i R1)"
      System::Call "*(i 0, i 0, i $HubGet.W, i $HubGet.H) p .r2"
      ; DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX
      System::Call 'user32::DrawTextW(p r4, w "$HubGet.Text", i -1, p r2, i 0x825)'
      System::Free $2
      System::Call "gdi32::SelectObject(p r4, p r1)"
    ${EndIf}
    System::Call "gdi32::SelectObject(p r4, p r5)"
    System::Call "gdi32::DeleteDC(p r4)"
    System::Call "user32::ReleaseDC(p 0, p r0)"
    Pop $8
    Pop $7
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Přidá do seznamu obrázků $1 plochu s výplní z $R0
  Function ${UN}HubGet.AddState
    Call ${UN}HubGet.DrawFill
    System::Call "comctl32::ImageList_Add(p r1, p R2, p 0)"
    System::Call "gdi32::DeleteObject(p R2)"
  FunctionEnd

  ; Tlačítko $HubGet.Hwnd s textem $HubGet.Text: hlavní ($HubGet.Main = 1) plné v barvě textu
  ; webu, ostatní tichá. Zůstává skutečným tlačítkem Windows (klávesnice, čtečky), jen má
  ; obrázek pro každý stav. $HubGet.X je okraj, ke
  ; kterému se zarovná ($HubGet.Edge = left/right); vrátí v něm levý okraj tlačítka.
  Function ${UN}HubGet.PaintButton
    Push $0
    Push $1
    Push $2
    Push $3
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    SendMessage $HubGet.Hwnd ${WM_SETTEXT} 0 "STR:$HubGet.Text"
    Push $HubGet.FontButton
    Call ${UN}HubGet.Measure
    !insertmacro HUBGET_PX $0 32
    IntOp $HubGet.W $HubGet.W + $0
    !insertmacro HUBGET_PX $0 88
    ${If} $HubGet.W < $0
      StrCpy $HubGet.W $0
    ${EndIf}
    !insertmacro HUBGET_PX $HubGet.H ${HUBGET_BUTTON_H}

    ; Stavy: běžný, pod myší, stisknutý, vypnutý, výchozí, pod perem
    System::Call "comctl32::ImageList_Create(i $HubGet.W, i $HubGet.H, i 0x18, i 6, i 0) p .r1"
    StrCpy $R3 $HubGet.FontButton
    !insertmacro HUBGET_PX $R4 6
    StrCpy $R5 ""
    ${If} $HubGet.Main = 1
      StrCpy $2 $HubGet.RefInk
      StrCpy $3 $HubGet.RefInkHot
      StrCpy $0 $HubGet.RefInkDown
      StrCpy $R1 $HubGet.RefBg
    ${Else}
      StrCpy $2 $HubGet.RefPill
      StrCpy $3 $HubGet.RefPillHot
      StrCpy $0 $HubGet.RefPillDown
      StrCpy $R1 $HubGet.RefInk
    ${EndIf}
    StrCpy $R0 $2
    Call ${UN}HubGet.AddState
    StrCpy $R0 $3
    Call ${UN}HubGet.AddState
    StrCpy $R0 $0
    Call ${UN}HubGet.AddState
    StrCpy $0 $R1
    StrCpy $R0 $HubGet.RefSheet
    StrCpy $R1 $HubGet.RefMuted
    Call ${UN}HubGet.AddState
    StrCpy $R1 $0
    StrCpy $R0 $2
    Call ${UN}HubGet.AddState
    StrCpy $R0 $3
    Call ${UN}HubGet.AddState

    ; Dosavadní obrázky uvolnit (BCM_GETIMAGELIST), nové nastavit (BCM_SETIMAGELIST,
    ; BUTTON_IMAGELIST_ALIGN_CENTER). BS_BITMAP: text je už v obrázku, tlačítko ho nekreslí
    System::Call "*(p 0, i 0, i 0, i 0, i 0, i 4) p .r2"
    SendMessage $HubGet.Hwnd 0x1603 0 $2
    System::Call "*$2(p .r3)"
    System::Call "*$2(p r1, i 0, i 0, i 0, i 0, i 4)"
    SendMessage $HubGet.Hwnd 0x1602 0 $2
    System::Free $2
    ${If} $3 <> 0
      System::Call "comctl32::ImageList_Destroy(p r3)"
    ${EndIf}
    System::Call "user32::GetWindowLong(p $HubGet.Hwnd, i -16) i .r2"
    IntOp $2 $2 | ${BS_BITMAP}
    System::Call "user32::SetWindowLong(p $HubGet.Hwnd, i -16, i r2)"

    ; Obrázek má přesně velikost tlačítka, takže zakryje i rámeček motivu Windows
    ${If} $HubGet.Edge == right
      IntOp $HubGet.X $HubGet.X - $HubGet.W
    ${EndIf}
    !insertmacro HUBGET_PX $HubGet.Y ${HUBGET_BUTTON_Y}
    System::Call "user32::SetWindowPos(p $HubGet.Hwnd, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x14)"
    ShowWindow $HubGet.Hwnd ${SW_SHOW}
    System::Call "user32::InvalidateRect(p $HubGet.Hwnd, p 0, i 1)"
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Tmavý motiv ovládacích prvků Windows (posuvníky)
  Function ${UN}HubGet.DarkTheme
    ${If} $HubGet.Dark = 1
      System::Call 'uxtheme::SetWindowTheme(p $HubGet.Hwnd, w "DarkMode_Explorer", p 0)'
    ${EndIf}
  FunctionEnd

  ; Okno po spuštění: velikost, barvy, písma, banner; systémové linky a nápisy skryté
  Function ${UN}HubGet.GUIInit
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6

    ; Zvětšení obrazovky, na které je okno
    System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .s"
    Pop $HubGet.Dpi
    ${If} $HubGet.Dpi < 96
      StrCpy $HubGet.Dpi 96
    ${EndIf}

    ; Tmavý nebo světlý motiv podle Windows
    StrCpy $HubGet.Dark 0
    ClearErrors
    ReadRegDWORD $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
    ${IfNot} ${Errors}
    ${AndIf} $0 = 0
      StrCpy $HubGet.Dark 1
    ${EndIf}
    ClearErrors
    ${If} $HubGet.Dark = 1
      StrCpy $HubGet.RefBg 0x000000
      StrCpy $HubGet.RefSheet 0x1E1C1C
      StrCpy $HubGet.RefInk 0xF7F5F5
      StrCpy $HubGet.RefMuted 0xA8A1A1
      StrCpy $HubGet.RefInkHot 0xDCDADA
      StrCpy $HubGet.RefInkDown 0xBEBCBC
      StrCpy $HubGet.RefPill 0x2E2C2C
      StrCpy $HubGet.RefPillHot 0x3D3A3A
      StrCpy $HubGet.RefPillDown 0x4C4848
      ${If} ${AtLeastBuild} 17763
        ; SetPreferredAppMode(ForceDark) – bez něj jsou posuvníky světlé
        System::Call "uxtheme::#135(i 2)"
        ; DWMWA_USE_IMMERSIVE_DARK_MODE
        System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)"
      ${EndIf}
    ${Else}
      StrCpy $HubGet.RefBg 0xFFFFFF
      StrCpy $HubGet.RefSheet 0xF7F5F5
      StrCpy $HubGet.RefInk 0x1F1D1D
      StrCpy $HubGet.RefMuted 0x6B6666
      StrCpy $HubGet.RefInkHot 0x3E3A3A
      StrCpy $HubGet.RefInkDown 0x5A5656
      StrCpy $HubGet.RefPill 0xEDE8E8
      StrCpy $HubGet.RefPillHot 0xE1DCDC
      StrCpy $HubGet.RefPillDown 0xD6D0D0
    ${EndIf}
    ${If} ${AtLeastBuild} 22000
      ; Windows 11: titulkový pruh v barvě okna (DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR)
      System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i $HubGet.RefBg, i 4)"
      System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 36, *i $HubGet.RefInk, i 4)"
    ${EndIf}

    ; Velikost okna podle obsahu, střed zůstane na místě
    System::Call "*(i, i, i, i) p .r0"
    System::Call "user32::GetWindowRect(p $HWNDPARENT, p r0)"
    System::Call "*$0(i .r1, i .r2, i .r3, i .r4)"
    System::Call "user32::GetClientRect(p $HWNDPARENT, p r0)"
    System::Call "*$0(i, i, i .r5, i .r6)"
    System::Free $0
    !insertmacro HUBGET_RECT 0 0 ${HUBGET_W} ${HUBGET_H}
    IntOp $5 $HubGet.W - $5 ; o kolik se změní šířka
    IntOp $6 $HubGet.H - $6
    IntOp $3 $3 - $1
    IntOp $3 $3 + $5
    IntOp $4 $4 - $2
    IntOp $4 $4 + $6
    IntOp $5 $5 / 2
    IntOp $6 $6 / 2
    IntOp $1 $1 - $5
    IntOp $2 $2 - $6
    System::Call "user32::SetWindowPos(p $HWNDPARENT, p 0, i r1, i r2, i r3, i r4, i 0x14)"
    !insertmacro HUBGET_COLORS $HWNDPARENT INK BG

    !insertmacro HUBGET_FONT $HubGet.FontBody 13 400 0 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontSmall 12 400 0 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontLink 12 400 1 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontTitle 20 600 0 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontValue 15 600 0 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontButton 13 600 0 "Segoe UI"
    !insertmacro HUBGET_FONT $HubGet.FontIcon 11 400 0 "Segoe MDL2 Assets"

    ; Prvky Modern UI, které nové rozložení nemá: pozadí záhlaví, linky, název a verze dole
    !insertmacro HUBGET_HIDE 1034
    !insertmacro HUBGET_HIDE 1035
    !insertmacro HUBGET_HIDE 1036
    !insertmacro HUBGET_HIDE 1045
    !insertmacro HUBGET_HIDE 1028
    !insertmacro HUBGET_HIDE 1256

    ; Místo pro stránky přes celé okno
    GetDlgItem $HubGet.Hwnd $HWNDPARENT 1018
    !insertmacro HUBGET_MOVE $HubGet.Hwnd 0 0 ${HUBGET_W} ${HUBGET_H}

    SendMessage $mui.Header.Text ${WM_SETFONT} $HubGet.FontTitle 0
    SendMessage $mui.Header.SubText ${WM_SETFONT} $HubGet.FontBody 0
    !insertmacro HUBGET_COLORS $mui.Header.Text INK BG
    !insertmacro HUBGET_COLORS $mui.Header.SubText MUTED BG

    ; Obrázky: tmavý banner vložila Modern UI (MUI_HEADERIMAGE_BITMAP), světlý se vybalí, jen když je potřeba
    StrCpy $HubGet.Text "$PLUGINSDIR\modern-header.bmp"
    ${If} $HubGet.Dark = 0
      File "/oname=$PLUGINSDIR\banner-light.bmp" "${UNIBOX_NSIS_DIR}\banner-light.bmp"
      StrCpy $HubGet.Text "$PLUGINSDIR\banner-light.bmp"
    ${EndIf}
    !if "${UN}" == ""
      ${If} $HubGet.Dark = 1
        File "/oname=$PLUGINSDIR\mark.bmp" "${UNIBOX_NSIS_DIR}\mark-dark.bmp"
      ${Else}
        File "/oname=$PLUGINSDIR\mark.bmp" "${UNIBOX_NSIS_DIR}\mark-light.bmp"
      ${EndIf}
    !endif
    StrCpy $HubGet.Hwnd $mui.Header.Image
    !insertmacro HUBGET_MOVE $HubGet.Hwnd 0 0 ${HUBGET_W} ${HUBGET_BANNER}
    Call ${UN}HubGet.SmoothImage

    GetDlgItem $HubGet.Next $HWNDPARENT 1
    GetDlgItem $HubGet.Cancel $HWNDPARENT 2
    GetDlgItem $HubGet.Back $HWNDPARENT 3

    !if "${UN}" == ""
      Call HubGet.Detect
    !endif
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; Průběh: tenký pruh, pod ním co se právě děje, vlevo dole Podrobnosti
  Function ${UN}HubGet.ProgressShow
    ; AutoCloseWindow platí jen pro instalátor, odinstalátor by zůstal stát na výpisu
    SetAutoClose true
    StrCpy $HubGet.Dialog $mui.InstFilesPage
    !if "${UN}" == ""
      ${If} $HubGet.Compare = 1
        !insertmacro HUBGET_PAGE 1 "$(hubgetUpdating)" "$(hubgetUpdatingText)"
      ${Else}
        !insertmacro HUBGET_PAGE 1 "$(hubgetInstalling)" "$(hubgetInstallingText)"
      ${EndIf}
    !else
      !insertmacro HUBGET_PAGE 1 "$(hubgetUninstalling)" "$(hubgetInstallingText)"
    !endif
    !insertmacro HUBGET_BUTTONS "${UN}" "" "" ""

    ; Bez motivu Windows má pruh vlastní barvy a žádný rámeček
    System::Call 'uxtheme::SetWindowTheme(p $mui.InstFilesPage.ProgressBar, w " ", w " ")'
    System::Call "user32::GetWindowLong(p $mui.InstFilesPage.ProgressBar, i -20) i .s"
    Pop $HubGet.X
    IntOp $HubGet.X $HubGet.X & 0xFFFDFDFF ; bez WS_EX_STATICEDGE a WS_EX_CLIENTEDGE
    System::Call "user32::SetWindowLong(p $mui.InstFilesPage.ProgressBar, i -20, i $HubGet.X)"
    System::Call "user32::GetWindowLong(p $mui.InstFilesPage.ProgressBar, i -16) i .s"
    Pop $HubGet.X
    IntOp $HubGet.X $HubGet.X & 0xFF7FFFFF ; bez WS_BORDER
    System::Call "user32::SetWindowLong(p $mui.InstFilesPage.ProgressBar, i -16, i $HubGet.X)"
    ; PBM_SETBARCOLOR, PBM_SETBKCOLOR
    SendMessage $mui.InstFilesPage.ProgressBar 0x0409 0 $HubGet.RefInk
    SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 $HubGet.RefSheet
    !insertmacro HUBGET_RECT ${HUBGET_PAD} 264 504 6
    ; SWP_FRAMECHANGED – jinak by zůstal starý rámeček
    System::Call "user32::SetWindowPos(p $mui.InstFilesPage.ProgressBar, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x34)"

    SendMessage $mui.InstFilesPage.Text ${WM_SETFONT} $HubGet.FontSmall 0
    !insertmacro HUBGET_COLORS $mui.InstFilesPage.Text MUTED BG
    !insertmacro HUBGET_MOVE $mui.InstFilesPage.Text ${HUBGET_PAD} 280 504 18

    !insertmacro HUBGET_PX $HubGet.X ${HUBGET_PAD}
    !insertmacro HUBGET_BUTTON "${UN}" $mui.InstFilesPage.ShowLogButton "$(hubgetDetails)" 0 left

    StrCpy $HubGet.Hwnd $mui.InstFilesPage.Log
    Call ${UN}HubGet.DarkTheme
    ; LVM_SETBKCOLOR, LVM_SETTEXTBKCOLOR, LVM_SETTEXTCOLOR
    SendMessage $mui.InstFilesPage.Log 0x1001 0 $HubGet.RefSheet
    SendMessage $mui.InstFilesPage.Log 0x1026 0 $HubGet.RefSheet
    SendMessage $mui.InstFilesPage.Log 0x1024 0 $HubGet.RefInk
    System::Call "user32::GetWindowLong(p $mui.InstFilesPage.Log, i -20) i .s"
    Pop $HubGet.X
    IntOp $HubGet.X $HubGet.X & 0xFFFDFDFF
    System::Call "user32::SetWindowLong(p $mui.InstFilesPage.Log, i -20, i $HubGet.X)"
    System::Call "user32::GetWindowLong(p $mui.InstFilesPage.Log, i -16) i .s"
    Pop $HubGet.X
    IntOp $HubGet.X $HubGet.X & 0xFF7FFFFF
    System::Call "user32::SetWindowLong(p $mui.InstFilesPage.Log, i -16, i $HubGet.X)"
    ; O 4 px širší než viditelná část: za posledním sloupcem kreslí tmavý motiv svislou čáru
    !insertmacro HUBGET_RECT ${HUBGET_PAD} 280 504 72
    System::Call "gdi32::CreateRectRgn(i 0, i 0, i $HubGet.W, i $HubGet.H) p .s"
    Pop $HubGet.Hwnd
    System::Call "user32::SetWindowRgn(p $mui.InstFilesPage.Log, p $HubGet.Hwnd, i 0)"
    IntOp $HubGet.W $HubGet.W + 4
    System::Call "user32::SetWindowPos(p $mui.InstFilesPage.Log, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x34)"
    ; LVM_SETCOLUMNWIDTH
    IntOp $HubGet.W $HubGet.W - 2
    SendMessage $mui.InstFilesPage.Log 0x101E 0 $HubGet.W
  FunctionEnd

  ; Instalace skončila: po chybě okno zůstane otevřené s podrobnostmi a tlačítkem Zavřít
  Function ${UN}HubGet.ProgressDone
    IfAbort 0 done
      !insertmacro HUBGET_BUTTONS "${UN}" "" "$(hubgetClose)" ""
      EnableWindow $HubGet.Cancel 1
    done:
  FunctionEnd

  ; Zavření okna na poslední stránce není zrušení: dokončí se jako tlačítkem, jen se nic nespustí
  Function ${UN}HubGet.OnAbort
    ${If} $HubGet.Done = 1
      StrCpy $HubGet.Run 0
      ; WM_COMMAND, tlačítko 1
      System::Call "user32::PostMessage(p $HWNDPARENT, i 0x111, p 1, p $HubGet.Next)"
      Abort
    ${EndIf}
  FunctionEnd

  ; Poslední stránka: křížek okna po instalaci Windows vypnou, tady má fungovat
  Function ${UN}HubGet.EnableClose
    StrCpy $HubGet.Done 1
    EnableWindow $HubGet.Cancel 1
    System::Call "user32::GetSystemMenu(p $HWNDPARENT, i 0) p .s"
    Pop $HubGet.Hwnd
    System::Call "user32::EnableMenuItem(p $HubGet.Hwnd, i 0xF060, i 0)"
  FunctionEnd

  ; Čtvereček zaškrtnutí $HubGet.Check podle $HubGet.CheckState
  Function ${UN}HubGet.PaintCheck
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    Push $0
    !insertmacro HUBGET_PX $HubGet.W 18
    StrCpy $HubGet.H $HubGet.W
    !insertmacro HUBGET_PX $R4 4
    StrCpy $R1 $HubGet.RefBg
    StrCpy $R3 $HubGet.FontIcon
    ${If} $HubGet.CheckState = 1
      StrCpy $R0 $HubGet.RefInk
      StrCpy $R5 ""
      StrCpy $HubGet.Text "${U+E73E}"
    ${Else}
      StrCpy $R0 $HubGet.RefMuted
      StrCpy $R5 $HubGet.RefBg
      StrCpy $HubGet.Text ""
    ${EndIf}
    Call ${UN}HubGet.DrawFill
    ; BM_SETIMAGE, IMAGE_BITMAP
    SendMessage $HubGet.Check 0x00F7 0 $R2 $0
    ${If} $0 <> 0
      System::Call "gdi32::DeleteObject(p r0)"
    ${EndIf}
    Pop $0
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  FunctionEnd

  ; Klepnutí na čtvereček (přepnul se sám) i na jeho popis
  Function ${UN}HubGet.CheckClick
    Pop $HubGet.Hwnd
    ${If} $HubGet.Hwnd != $HubGet.Check
      SendMessage $HubGet.Check ${BM_CLICK} 0 0
      Return
    ${EndIf}
    ${NSD_GetState} $HubGet.Check $HubGet.CheckState
    Call ${UN}HubGet.PaintCheck
  FunctionEnd

!macroend

!insertmacro UNIBOX_FUNCTIONS ""
!insertmacro UNIBOX_FUNCTIONS "un."

; Zaškrtávátko s popisem. Skutečný BUTTON (klávesnice, čtečky ho přečtou i s popisem), jen má
; obrázek místo systémového modrého čtverečku.
!macro HUBGET_CHECK UN Y TEXT CHECKED
  StrCpy $HubGet.CheckState ${CHECKED}
  !insertmacro HUBGET_RECT ${HUBGET_PAD} ${Y} 18 18
  nsDialogs::CreateControl BUTTON ${DEFAULT_STYLES}|${WS_TABSTOP}|${BS_AUTOCHECKBOX}|${BS_PUSHLIKE}|${BS_BITMAP} 0 $HubGet.X $HubGet.Y $HubGet.W $HubGet.H "${TEXT}"
  Pop $HubGet.Check
  ${NSD_SetState} $HubGet.Check $HubGet.CheckState
  ${NSD_OnClick} $HubGet.Check ${UN}HubGet.CheckClick
  Call ${UN}HubGet.PaintCheck
  !insertmacro HUBGET_TEXT $HubGet.Hwnd 52 ${Y} 476 18 "${TEXT}" $HubGet.FontBody INK 0
  ${NSD_OnClick} $HubGet.Hwnd ${UN}HubGet.CheckClick
!macroend

; ── Stránky instalátoru ──────────────────────────────────────────────────

; Co je v počítači: verze HubGetu (nebo Uniboxu, dřívější název) a jestli je z balíčku MSI
Function HubGet.Detect
  Push $0
  Push $1
  Push $R0
  Push $R1
  Push $R6
  StrCpy $HubGet.Compare ""
  StrCpy $HubGet.Msi 0
  Call FindWixInstall
  ${If} $R6 != ""
    StrCpy $HubGet.Msi 1
    ReadRegStr $HubGet.Installed HKLM "$R6" "DisplayVersion"
  ${Else}
    ReadRegStr $HubGet.Installed SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $HubGet.Installed == ""
      ReadRegStr $HubGet.Installed HKCU "${HUBGET_LEGACY_UNINSTKEY}" "DisplayVersion"
    ${EndIf}
  ${EndIf}
  ${If} $HubGet.Installed != ""
    nsis_tauri_utils::SemverCompare "${VERSION}" $HubGet.Installed
    Pop $HubGet.Compare
  ${EndIf}
  StrCpy $HubGet.HadShortcut 0
  ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
  ${OrIf} ${FileExists} "$DESKTOP\${HUBGET_LEGACY_NAME}.lnk"
    StrCpy $HubGet.HadShortcut 1
  ${EndIf}
  ClearErrors
  Pop $R6
  Pop $R1
  Pop $R0
  Pop $1
  Pop $0
FunctionEnd

; 1. Úvod: co HubGet je, údaje a složka
Function HubGet.WelcomeCreate
  ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
  nsDialogs::Create 1018
  Pop $HubGet.Dialog
  !insertmacro HUBGET_PAGE 1 "$(hubgetWelcomeTitle)" "$(hubgetWelcomeText)"
  !insertmacro HUBGET_LINE ${HUBGET_PAD} 276 504 1
  ${If} $HubGet.Compare = 1
    !insertmacro HUBGET_STAT 24 130 "$(hubgetVersion)" "$HubGet.Installed → ${VERSION}"
  ${Else}
    !insertmacro HUBGET_STAT 24 130 "$(hubgetVersion)" "${VERSION}"
  ${EndIf}
  !insertmacro HUBGET_STAT 170 110 "$(hubgetSize)" "${HUBGET_SIZE_MB} MB"
  !insertmacro HUBGET_STAT 290 110 "$(hubgetLicenseLabel)" "MIT"
  !insertmacro HUBGET_STAT 410 118 "$(hubgetAdmin)" "$(hubgetAdminNo)"
  ; Aktualizace zůstává ve stejné složce. Vybrat ji jde i vedle balíčku MSI (ten je jinde) a když
  ; v původní složce HubGet není – třeba disk, na kterém byl, už není připojený
  ${If} $HubGet.Installed == ""
  ${OrIf} $HubGet.Msi = 1
  ${OrIfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro HUBGET_TEXT $HubGet.PathLabel ${HUBGET_PAD} 367 240 18 "$INSTDIR" $HubGet.FontSmall MUTED ${SS_PATHELLIPSIS}
    !insertmacro HUBGET_LINK "" $HubGet.ChangeLink ${HUBGET_PAD} 367 "$(hubgetChange)" HubGet.ChangeFolder
    Call HubGet.PlacePath
  ${EndIf}
  !insertmacro HUBGET_BUTTONS "" "$(hubgetContinue)" "$(hubgetCancel)" ""
  nsDialogs::Show
FunctionEnd

; Pokračovat jen s připojeným diskem, na kterém je místo – jinak by instalace skončila v půlce
Function HubGet.WelcomeLeave
  Push $0
  Push $1
  StrCpy $HubGet.Text ""
  ${GetRoot} "$INSTDIR" $0
  ; 1 = DRIVE_NO_ROOT_DIR
  System::Call 'kernel32::GetDriveTypeW(w "$0\") i .r1'
  ${If} $1 = 1
    StrCpy $HubGet.Text "$(hubgetDriveMissing)"
  ${Else}
    ${DriveSpace} "$0\" "/D=F /S=M" $1
    ${If} $1 != ""
    ${AndIf} $1 <= ${HUBGET_SIZE_MB}
      StrCpy $HubGet.Text "$(hubgetDriveFull)"
    ${EndIf}
  ${EndIf}
  ClearErrors
  Pop $1
  Pop $0
  ${If} $HubGet.Text != ""
    MessageBox MB_OK|MB_ICONINFORMATION "$HubGet.Text"
    Abort
  ${EndIf}
FunctionEnd

; Cesta zabere jen tolik místa, kolik potřebuje, odkaz je hned za ní
Function HubGet.PlacePath
  Push $0
  StrCpy $HubGet.Text $INSTDIR
  Push $HubGet.FontSmall
  Call HubGet.Measure
  IntOp $HubGet.W $HubGet.W + 2
  !insertmacro HUBGET_PX $0 240
  ${If} $HubGet.W > $0
    StrCpy $HubGet.W $0
  ${EndIf}
  !insertmacro HUBGET_PX $HubGet.X ${HUBGET_PAD}
  !insertmacro HUBGET_PX $HubGet.Y 367
  !insertmacro HUBGET_PX $HubGet.H 18
  SendMessage $HubGet.PathLabel ${WM_SETTEXT} 0 "STR:$INSTDIR"
  System::Call "user32::SetWindowPos(p $HubGet.PathLabel, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x14)"
  IntOp $HubGet.X $HubGet.X + $HubGet.W
  !insertmacro HUBGET_PX $0 8
  IntOp $HubGet.X $HubGet.X + $0
  ; SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE
  System::Call "user32::SetWindowPos(p $HubGet.ChangeLink, p 0, i $HubGet.X, i $HubGet.Y, i 0, i 0, i 0x15)"
  Pop $0
FunctionEnd

Function HubGet.ChangeFolder
  Pop $HubGet.Hwnd
  Push $0
  Push $1
  Push $2
  nsDialogs::SelectFolderDialog "$(hubgetFolder)" "$INSTDIR"
  Pop $0
  ${If} $0 == "error"
  ${OrIf} $0 == ""
    Goto done
  ${EndIf}
  ; Kořen disku má lomítko na konci
  StrCpy $1 $0 1 -1
  ${If} $1 == "\"
    StrCpy $0 $0 -1
  ${EndIf}

  ; Windows zvládnou cestu do 260 znaků, složka HubGet s ikonami jich potřebuje skoro 90
  StrLen $1 $0
  ${If} $1 > 160
    MessageBox MB_OK|MB_ICONINFORMATION "$(hubgetFolderLong)"
    Goto done
  ${EndIf}

  ; HubGet se instaluje bez práv správce – do složky musí jít zapisovat už teď
  ClearErrors
  GetTempFileName $1 "$0\"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONINFORMATION "$(hubgetFolderDenied)"
    Goto done
  ${EndIf}
  Delete $1
  ${GetRoot} "$0" $1
  ${DriveSpace} "$1\" "/D=F /S=M" $2
  ${If} $2 != ""
  ${AndIf} $2 <= ${HUBGET_SIZE_MB}
    MessageBox MB_OK|MB_ICONINFORMATION "$(hubgetFolderFull)"
    Goto done
  ${EndIf}

  ; Vždy vlastní složka HubGet
  ${GetFileName} "$0" $1
  ${If} $1 != "${PRODUCTNAME}"
    StrCpy $0 "$0\${PRODUCTNAME}"
  ${EndIf}
  StrCpy $INSTDIR $0
  Call HubGet.PlacePath
  done:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; 2. Soukromí a licence: bez banneru, ať je co nejvíc vidět z textu
Function HubGet.LicenseShow
  Push $0
  StrCpy $HubGet.Dialog $mui.LicensePage
  !insertmacro HUBGET_PAGE 0 "$(hubgetPrivacyTitle)" "$(hubgetPrivacyText)"
  ShowWindow $mui.LicensePage.TopText ${SW_HIDE}
  ShowWindow $mui.LicensePage.Text ${SW_HIDE}

  ; Logo vlevo od nadpisu (STATIC s obrázkem)
  StrCpy $HubGet.Text "$PLUGINSDIR\mark.bmp"
  !insertmacro HUBGET_RECT ${HUBGET_PAD} 20 40 40
  System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x5000000E, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, p $mui.LicensePage, p 0, p 0, p 0) p .s'
  Pop $HubGet.Hwnd
  Call HubGet.SmoothImage

  ; Text: barvy okna, bez rámečku, s okrajem
  StrCpy $HubGet.Hwnd $mui.LicensePage.LicenseText
  Call HubGet.DarkTheme
  System::Call "user32::GetWindowLong(p $HubGet.Hwnd, i -20) i .s"
  Pop $HubGet.X
  IntOp $HubGet.X $HubGet.X & 0xFFFDFDFF ; bez WS_EX_STATICEDGE a WS_EX_CLIENTEDGE
  System::Call "user32::SetWindowLong(p $HubGet.Hwnd, i -20, i $HubGet.X)"
  System::Call "user32::GetWindowLong(p $HubGet.Hwnd, i -16) i .s"
  Pop $HubGet.X
  IntOp $HubGet.X $HubGet.X & 0xFF7FFFFF ; bez WS_BORDER
  System::Call "user32::SetWindowLong(p $HubGet.Hwnd, i -16, i $HubGet.X)"
  !insertmacro HUBGET_RECT ${HUBGET_PAD} 80 504 260
  System::Call "user32::SetWindowPos(p $HubGet.Hwnd, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x34)"
  ; EM_SETBKGNDCOLOR
  SendMessage $HubGet.Hwnd 0x0443 0 $HubGet.RefSheet
  ; EM_SETCHARFORMAT, SCF_ALL, jen barva (CFM_COLOR)
  System::Call "*(i 60, i 0x40000000, i 0, i 0, i 0, i $HubGet.RefInk, i 0, &t32) p .r0"
  System::Call "user32::SendMessage(p $HubGet.Hwnd, i 0x0444, p 4, p r0)"
  System::Free $0
  ; EM_SETRECT
  !insertmacro HUBGET_RECT 12 10 484 240
  IntOp $HubGet.W $HubGet.W + $HubGet.X
  IntOp $HubGet.H $HubGet.H + $HubGet.Y
  System::Call "*(i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H) p .r0"
  System::Call "user32::SendMessage(p $HubGet.Hwnd, i 0x00B3, p 0, p r0)"
  System::Free $0

  ${If} $HubGet.Installed == ""
    !insertmacro HUBGET_BUTTONS "" "$(hubgetAgreeInstall)" "$(hubgetCancel)" "$(hubgetBack)"
  ${ElseIf} $HubGet.Compare = 1
  ${AndIf} $HubGet.Msi <> 1
    !insertmacro HUBGET_BUTTONS "" "$(hubgetAgreeUpdate)" "$(hubgetCancel)" "$(hubgetBack)"
  ${Else}
    ; Ještě následuje stránka s volbou (stejná nebo novější verze, balíček MSI)
    !insertmacro HUBGET_BUTTONS "" "$(hubgetAgree)" "$(hubgetCancel)" "$(hubgetBack)"
  ${EndIf}
  Pop $0
FunctionEnd

; 3. Volba, když aktualizace nestačí: stejná verze, novější verze nebo balíček MSI. Volá ji
; PageReinstall ze šablony s porovnáním verzí v $R0; volbu čte PageLeaveReinstall z $HubGet.Choice
; (1 = hlavní tlačítko, 0 = odkaz).
Function HubGet.ReinstallCreate
  nsDialogs::Create 1018
  Pop $HubGet.Dialog
  StrCpy $HubGet.Choice 1
  ${If} $WixMode = 1
    !insertmacro HUBGET_PAGE 1 "$(hubgetMsiTitle)" "$(hubgetMsiText)"
    !insertmacro HUBGET_BUTTONS "" "$(hubgetContinue)" "$(hubgetCancel)" "$(hubgetBack)"
  ${ElseIf} $R0 = 0
    !insertmacro HUBGET_PAGE 1 "$(hubgetSameTitle)" "$(hubgetSameText)"
    !insertmacro HUBGET_LINK "" $HubGet.Hwnd ${HUBGET_PAD} 276 "$(hubgetUnTitle)" HubGet.OtherChoice
    !insertmacro HUBGET_BUTTONS "" "$(hubgetReinstall)" "$(hubgetCancel)" "$(hubgetBack)"
  ${Else}
    !insertmacro HUBGET_PAGE 1 "$(hubgetNewerTitle)" "$(hubgetNewerText)"
    !if "${ALLOWDOWNGRADES}" == "true"
      !insertmacro HUBGET_LINK "" $HubGet.Hwnd ${HUBGET_PAD} 276 "$(hubgetNewerKeep)" HubGet.OtherChoice
    !endif
    !insertmacro HUBGET_BUTTONS "" "$(hubgetNewerUninstall)" "$(hubgetCancel)" "$(hubgetBack)"
  ${EndIf}
  nsDialogs::Show
FunctionEnd

; Odkaz: druhá volba a dál jako hlavním tlačítkem
Function HubGet.OtherChoice
  Pop $HubGet.Hwnd
  StrCpy $HubGet.Choice 0
  System::Call "user32::PostMessage(p $HWNDPARENT, i 0x111, p 1, p $HubGet.Next)"
FunctionEnd

; 5. Hotovo
Function HubGet.FinishCreate
  ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
  nsDialogs::Create 1018
  Pop $HubGet.Dialog
  StrCpy $HubGet.Check ""
  ${If} $HubGet.Compare = 1
    !insertmacro HUBGET_PAGE 1 "$(hubgetUpdated)" "$(hubgetUpdatedText)"
  ${Else}
    !insertmacro HUBGET_PAGE 1 "$(hubgetInstalled)" "$(hubgetInstalledText)"
  ${EndIf}
  ; Zástupce na ploše jen u první instalace; později platí, jestli tam předtím byl
  ${If} $HubGet.Installed == ""
  ${OrIf} $HubGet.Msi = 1
    !insertmacro HUBGET_CHECK "" 276 "$(createDesktop)" 1
  ${EndIf}
  StrCpy $HubGet.Run 1
  Call HubGet.EnableClose
  !insertmacro HUBGET_BUTTONS "" "$(hubgetOpen)" "$(hubgetClose)" ""
  nsDialogs::Show
FunctionEnd

Function HubGet.FinishLeave
  ${If} $HubGet.Check == ""
    StrCpy $HubGet.CheckState $HubGet.HadShortcut
  ${EndIf}
  ${If} $HubGet.CheckState = 1
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}
  ${If} $HubGet.Run = 1
    Call RunMainBinary
  ${EndIf}
FunctionEnd

; ── Stránky odinstalátoru ────────────────────────────────────────────────

Function un.HubGet.ConfirmCreate
  ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
  nsDialogs::Create 1018
  Pop $HubGet.Dialog
  !insertmacro HUBGET_PAGE 1 "$(hubgetUnTitle)" "$(hubgetUnText)"
  !insertmacro HUBGET_CHECK "un." 276 "$(hubgetUnData)" 0
  !insertmacro HUBGET_BUTTONS "un." "$(hubgetUninstall)" "$(hubgetCancel)" ""
  nsDialogs::Show
FunctionEnd

Function un.HubGet.ConfirmLeave
  StrCpy $DeleteAppDataCheckboxState $HubGet.CheckState
FunctionEnd

Function un.HubGet.DoneCreate
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Abort
  ${EndIf}
  nsDialogs::Create 1018
  Pop $HubGet.Dialog
  !insertmacro HUBGET_PAGE 1 "$(hubgetUninstalled)" "$(hubgetUninstalledText)"
  Call un.HubGet.EnableClose
  !insertmacro HUBGET_BUTTONS "un." "$(hubgetClose)" "" ""
  nsDialogs::Show
FunctionEnd
