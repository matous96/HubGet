; Vzhled instalátoru HubGetu (NSIS, Modern UI 2) – nastavení, která musí
; platit ještě před stránkami. Šablona installer.nsi ho vkládá jako
; installerHooks (tauri.conf.json); stránky, texty a kreslení jsou
; v unibox-pages.nsh, který se vkládá až po jazycích.
;
; Okno vypadá jako detail aplikace v HubGetu: nahoře banner s logem, pod ním údaje
; a jedno hlavní tlačítko. Černobíle jako web hubget.eu, tmavě nebo světle podle Windows.

!define UNIBOX_NSIS_DIR "${__FILEDIR__}"

!include WinVer.nsh

; Písmo Windows 10 / 11 místo zastaralého „MS Shell Dlg“
SetFont "Segoe UI" 9

; Rozměry okna v pixelech při 100 % (HUBGET_PX je přepočítá podle obrazovky)
!define HUBGET_W 552
!define HUBGET_H 416
!define HUBGET_BANNER 168
!define HUBGET_PAD 24
!define HUBGET_BUTTON_H 32
!define HUBGET_BUTTON_Y 360

; Barvy webu (website/styles.css): pozadí, plocha, linka, text, tlumený text
!define HUBGET_DARK_BG 000000
!define HUBGET_DARK_SHEET 1C1C1E
!define HUBGET_DARK_LINE 38383B
!define HUBGET_DARK_INK F5F5F7
!define HUBGET_DARK_MUTED A1A1A8
!define HUBGET_LIGHT_BG FFFFFF
!define HUBGET_LIGHT_SHEET F5F5F7
!define HUBGET_LIGHT_LINE DCDCE1
!define HUBGET_LIGHT_INK 1D1D1F
!define HUBGET_LIGHT_MUTED 66666B

; Názvy okna
Caption "$(hubgetCaption)"
UninstallCaption "$(hubgetUnCaption)"

; Úprava okna po spuštění instalátoru i odinstalátoru; zavření okna na poslední stránce
!define MUI_CUSTOMFUNCTION_GUIINIT HubGet.GUIInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.HubGet.GUIInit
!define MUI_CUSTOMFUNCTION_ABORT HubGet.OnAbort
!define MUI_CUSTOMFUNCTION_UNABORT un.HubGet.OnAbort

; Průběh bez dlouhého výpisu – ukáže ho tlačítko Podrobnosti; po instalaci rovnou poslední stránka
ShowInstDetails hide
ShowUninstDetails hide
AutoCloseWindow true

; Okno a jeho části
Var HubGet.Dpi
Var HubGet.Dark
Var HubGet.Dialog
Var HubGet.Next
Var HubGet.Cancel
Var HubGet.Back
; Barvy pro kreslení (COLORREF)
Var HubGet.RefBg
Var HubGet.RefSheet
Var HubGet.RefInk
Var HubGet.RefMuted
Var HubGet.RefInkHot
Var HubGet.RefInkDown
Var HubGet.RefPill
Var HubGet.RefPillHot
Var HubGet.RefPillDown
; Písma
Var HubGet.FontBody
Var HubGet.FontSmall
Var HubGet.FontTitle
Var HubGet.FontValue
Var HubGet.FontLink
Var HubGet.FontButton
Var HubGet.FontIcon
; Předávání hodnot mezi makry a funkcemi
Var HubGet.X
Var HubGet.Y
Var HubGet.W
Var HubGet.H
Var HubGet.Hwnd
Var HubGet.Text
Var HubGet.Main
Var HubGet.Edge
; Stav: nainstalovaná verze, porovnání s touto (1 = novější, 0 = stejná, -1 = starší), volby na stránkách
Var HubGet.Installed
Var HubGet.Compare
Var HubGet.Choice
Var HubGet.Msi
Var HubGet.HadShortcut
Var HubGet.PathLabel
Var HubGet.ChangeLink
Var HubGet.Check
Var HubGet.CheckState
Var HubGet.Done
Var HubGet.Run

; Styly statického textu, které NSIS nezná jménem
!define /ifndef SS_NOPREFIX 0x80
!define /ifndef SS_PATHELLIPSIS 0x8000

; Pixely při 100 % → pixely na této obrazovce
!macro HUBGET_PX OUT PX
  IntOp ${OUT} ${PX} * $HubGet.Dpi
  IntOp ${OUT} ${OUT} + 48
  IntOp ${OUT} ${OUT} / 96
!macroend

; Poloha a velikost pro další prvek
!macro HUBGET_RECT X Y W H
  !insertmacro HUBGET_PX $HubGet.X ${X}
  !insertmacro HUBGET_PX $HubGet.Y ${Y}
  !insertmacro HUBGET_PX $HubGet.W ${W}
  !insertmacro HUBGET_PX $HubGet.H ${H}
!macroend

; SWP_NOZORDER | SWP_NOACTIVATE
!macro HUBGET_MOVE HWND X Y W H
  !insertmacro HUBGET_RECT ${X} ${Y} ${W} ${H}
  System::Call "user32::SetWindowPos(p ${HWND}, p 0, i $HubGet.X, i $HubGet.Y, i $HubGet.W, i $HubGet.H, i 0x14)"
!macroend

; Barva textu a pozadí prvku podle motivu Windows (SetCtlColors bere jen barvy známé při sestavení)
!macro HUBGET_COLORS HWND TEXT BACK
  ${If} $HubGet.Dark = 1
    SetCtlColors ${HWND} ${HUBGET_DARK_${TEXT}} ${HUBGET_DARK_${BACK}}
  ${Else}
    SetCtlColors ${HWND} ${HUBGET_LIGHT_${TEXT}} ${HUBGET_LIGHT_${BACK}}
  ${EndIf}
!macroend

; Text na vlastní stránce (nsDialogs)
!macro HUBGET_TEXT OUT X Y W H TEXT FONT COLOR STYLE
  !insertmacro HUBGET_RECT ${X} ${Y} ${W} ${H}
  nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_NOTIFY}|${SS_NOPREFIX}|${STYLE} 0 $HubGet.X $HubGet.Y $HubGet.W $HubGet.H "${TEXT}"
  Pop ${OUT}
  SendMessage ${OUT} ${WM_SETFONT} ${FONT} 1
  !insertmacro HUBGET_COLORS ${OUT} ${COLOR} BG
!macroend

; Tenká linka
!macro HUBGET_LINE X Y W H
  !insertmacro HUBGET_RECT ${X} ${Y} ${W} ${H}
  nsDialogs::CreateControl STATIC ${DEFAULT_STYLES} 0 $HubGet.X $HubGet.Y $HubGet.W $HubGet.H ""
  Pop $HubGet.Hwnd
  !insertmacro HUBGET_COLORS $HubGet.Hwnd LINE LINE
!macroend

; Údaj jako v detailu aplikace: popisek a pod ním hodnota
!macro HUBGET_STAT X W LABEL VALUE
  !insertmacro HUBGET_TEXT $HubGet.Hwnd ${X} 292 ${W} 16 "${LABEL}" $HubGet.FontSmall MUTED 0
  !insertmacro HUBGET_TEXT $HubGet.Hwnd ${X} 310 ${W} 22 "${VALUE}" $HubGet.FontValue INK 0
!macroend

; Podtržený odkaz, šířka podle textu
!macro HUBGET_LINK UN OUT X Y TEXT CLICK
  StrCpy $HubGet.Text "${TEXT}"
  Push $HubGet.FontLink
  Call ${UN}HubGet.Measure
  !insertmacro HUBGET_PX $HubGet.X ${X}
  !insertmacro HUBGET_PX $HubGet.Y ${Y}
  !insertmacro HUBGET_PX $HubGet.H 18
  IntOp $HubGet.W $HubGet.W + 4
  nsDialogs::CreateControl ${__NSD_Link_CLASS} ${__NSD_Link_STYLE} ${__NSD_Link_EXSTYLE} $HubGet.X $HubGet.Y $HubGet.W $HubGet.H "${TEXT}"
  Pop ${OUT}
  SendMessage ${OUT} ${WM_SETFONT} $HubGet.FontLink 1
  !insertmacro HUBGET_COLORS ${OUT} INK BG
  ${NSD_OnClick} ${OUT} ${CLICK}
!macroend

; Přechod z Uniboxu (dřívější název) – odinstalace staré verze, zástupci, automatické spuštění
!include "${UNIBOX_NSIS_DIR}\hubget-migrate.nsh"
