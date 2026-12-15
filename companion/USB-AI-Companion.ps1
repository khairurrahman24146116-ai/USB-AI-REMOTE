param([switch]$SelfTest, [switch]$UiTest)

$ErrorActionPreference = 'Stop'

$script:AppAliases = [ordered]@{
  'notepad'    = 'notepad.exe'
  'calc'       = 'calc.exe'
  'calculator' = 'calc.exe'
  'explorer'   = 'explorer.exe'
  'cmd'        = 'cmd.exe'
  'powershell' = 'powershell.exe'
  'wt'         = 'wt.exe'
  'chrome'     = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
  'msedge'     = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
  'edge'       = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
  'code'       = 'code.cmd'
  'laragon'    = 'C:\laragon\laragon.exe'
}

$script:SearchRoots = @(
  $env:USERPROFILE,
  'D:\',
  'C:\laragon'
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

function Write-CompanionLog {
  param([string]$Message)
  $line = '[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $Message
  if ($script:LogBox) {
    $script:LogBox.AppendText($line + [Environment]::NewLine)
    $script:LogBox.SelectionStart = $script:LogBox.TextLength
    $script:LogBox.ScrollToCaret()
  } else {
    Write-Host $line
  }
  if ($script:StatusLabel) {
    $script:StatusLabel.Text = $Message
  }
}

function Resolve-CompanionApp {
  param([string]$Name)
  $name = ([string]$Name).Trim()
  if (-not $name) { return $null }
  $key = $name.ToLowerInvariant()

  if ($script:AppAliases.Contains($key)) {
    $candidate = [string]$script:AppAliases[$key]
    if (Test-Path -LiteralPath $candidate) {
      return (Resolve-Path -LiteralPath $candidate).Path
    }
    if ($candidate -notmatch '\\') {
      return $candidate
    }
  }

  if (Test-Path -LiteralPath $name) {
    return (Resolve-Path -LiteralPath $name).Path
  }

  $escaped = [System.Management.Automation.WildcardPattern]::Escape($key)
  $shortcutRoots = @(
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
  )
  foreach ($root in $shortcutRoots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    $match = Get-ChildItem -LiteralPath $root -Recurse -Filter '*.lnk' -File -ErrorAction SilentlyContinue |
      Where-Object { $_.BaseName -like "*$escaped*" } |
      Select-Object -First 1
    if ($match) { return $match.FullName }
  }

  $exeRoots = @(
    'C:\Program Files',
    'C:\Program Files (x86)',
    (Join-Path $env:LOCALAPPDATA 'Programs'),
    'C:\laragon'
  ) | Where-Object { Test-Path -LiteralPath $_ }
  foreach ($root in $exeRoots) {
    $match = Get-ChildItem -LiteralPath $root -Recurse -Depth 4 -Filter "*$escaped*.exe" -File -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if ($match) { return $match.FullName }
  }

  return $null
}

function Find-CompanionFiles {
  param(
    [string]$Query,
    [int]$MaxResults = 40,
    [string[]]$Roots
  )

  $query = ([string]$Query).Trim()
  if (-not $query) { return @() }

  $searchRoots = if ($Roots) { $Roots } else { $script:SearchRoots }
  $pattern = '*' + [System.Management.Automation.WildcardPattern]::Escape($query) + '*'
  $results = New-Object System.Collections.Generic.List[string]

  foreach ($root in $searchRoots) {
    if ($results.Count -ge $MaxResults) { break }
    if (-not (Test-Path -LiteralPath $root)) { continue }
    try {
      Get-ChildItem -LiteralPath $root -Recurse -Depth 8 -File -Filter $pattern -ErrorAction SilentlyContinue |
        ForEach-Object {
          if ($results.Count -lt $MaxResults) {
            [void]$results.Add($_.FullName)
          }
        }
    } catch {
      continue
    }
  }

  return $results.ToArray()
}

function Test-CompanionAllowedPath {
  param([string]$Path)
  if (-not $Path) { return $false }
  try {
    $full = [System.IO.Path]::GetFullPath($Path)
  } catch {
    return $false
  }

  foreach ($root in $script:SearchRoots) {
    $rootFull = [System.IO.Path]::GetFullPath($root).TrimEnd('\')
    if ($full.Equals($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
      return $true
    }
    if ($full.StartsWith($rootFull + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
      return $true
    }
  }

  return $false
}

function Show-CompanionResults {
  param([string[]]$Paths)
  if (-not $script:ResultList) { return }

  $script:ResultList.BeginUpdate()
  try {
    $script:ResultList.Items.Clear()
    foreach ($path in @($Paths)) {
      [void]$script:ResultList.Items.Add($path)
    }
  } finally {
    $script:ResultList.EndUpdate()
  }
}

function Invoke-CompanionLine {
  param([string]$Line)
  $line = ([string]$Line).Trim()
  if (-not $line) { return }

  Write-CompanionLog "> $line"

  if ($line -match '(?i)^(help|bantuan)$') {
    Write-CompanionLog 'Perintah: open <aplikasi> | find <kata> | openpath <path> | clear | help'
    return
  }

  if ($line -match '(?i)^(clear|bersihkan)$') {
    if ($script:LogBox) { $script:LogBox.Clear() }
    Show-CompanionResults @()
    return
  }

  if ($line -match '(?i)^(openpath|open\s+path|buka\s+path)\s+(.+)$') {
    $target = $Matches[2].Trim().Trim([char]'"')
    if (-not (Test-Path -LiteralPath $target)) {
      Write-CompanionLog "Path tidak ditemukan: $target"
      return
    }
    $full = (Resolve-Path -LiteralPath $target).Path
    if (-not (Test-CompanionAllowedPath $full)) {
      Write-CompanionLog "Path di luar area aman: $full"
      return
    }
    try {
      Start-Process -FilePath $full
      Write-CompanionLog "Membuka $full"
    } catch {
      Write-CompanionLog "Gagal membuka: $($_.Exception.Message)"
    }
    return
  }

  if ($line -match '(?i)^(open|buka)\s+(.+)$') {
    $name = $Matches[2].Trim().Trim([char]'"')
    $target = Resolve-CompanionApp $name
    if (-not $target) {
      Write-CompanionLog "Aplikasi '$name' tidak ditemukan. Coba openpath dengan path lengkap."
      return
    }
    try {
      Start-Process -FilePath $target
      Write-CompanionLog "Membuka $name -> $target"
    } catch {
      Write-CompanionLog "Gagal membuka: $($_.Exception.Message)"
    }
    return
  }

  if ($line -match '(?i)^(find|cari)\s+(.+)$') {
    $query = $Matches[2].Trim()
    Write-CompanionLog "Mencari '$query'... (mungkin perlu beberapa detik)"
    $files = @(Find-CompanionFiles -Query $query -MaxResults 40)
    Show-CompanionResults $files
    if ($files.Count -eq 0) {
      Write-CompanionLog "Tidak ada file cocok untuk '$query'."
      return
    }
    Write-CompanionLog "Ditemukan $($files.Count) hasil. Klik dua kali hasil untuk membuka."
    return
  }

  Write-CompanionLog "Perintah tidak dikenal: $line. Ketik help."
}

if ($SelfTest) {
  $failures = New-Object System.Collections.Generic.List[string]

  $laragon = Resolve-CompanionApp 'laragon'
  if ($laragon -and (Test-Path -LiteralPath $laragon)) {
    Write-Host "PASS resolve laragon -> $laragon"
  } else {
    $failures.Add('resolve laragon')
  }

  $notepad = Resolve-CompanionApp 'notepad'
  if ($notepad -eq 'notepad.exe') {
    Write-Host "PASS resolve notepad -> $notepad"
  } else {
    $failures.Add('resolve notepad')
  }

  $found = @(Find-CompanionFiles -Query 'ui.test.js' -MaxResults 5 -Roots @('D:\USB-AI-REMOTE'))
  if ($found.Count -ge 1) {
    Write-Host "PASS search ui.test.js -> $($found[0])"
  } else {
    $failures.Add('search ui.test.js')
  }

  if (Test-CompanionAllowedPath 'C:\laragon\laragon.exe') {
    Write-Host 'PASS allow laragon path'
  } else {
    $failures.Add('allow laragon path')
  }

  if (-not (Test-CompanionAllowedPath 'C:\Windows\System32\calc.exe')) {
    Write-Host 'PASS reject outside path'
  } else {
    $failures.Add('reject outside path')
  }

  if ($failures.Count -gt 0) {
    Write-Host "FAIL: $($failures -join ', ')"
    exit 1
  }

  Write-Host 'SELF-TEST OK'
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$csharp = @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class CompanionHotkeyForm : Form
{
    private const int WM_HOTKEY = 0x0312;
    private const int MOD_ALT = 0x0001;
    private const int MOD_CONTROL = 0x0002;

    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, int fsModifiers, int vk);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    public event EventHandler HotkeyPressed;
    public bool HotkeyRegistered { get; private set; }
    public int HotkeyError { get; private set; }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        HotkeyRegistered = RegisterHotKey(this.Handle, 1, MOD_CONTROL | MOD_ALT, (int)Keys.J);
        if (!HotkeyRegistered) HotkeyError = Marshal.GetLastWin32Error();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        if (HotkeyRegistered) UnregisterHotKey(this.Handle, 1);
        base.OnFormClosed(e);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY)
        {
            EventHandler handler = HotkeyPressed;
            if (handler != null) handler(this, EventArgs.Empty);
        }
        base.WndProc(ref m);
    }
}
'@
Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Windows.Forms,System.Drawing

$form = New-Object CompanionHotkeyForm
$form.Text = 'USB AI Companion'
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$form.ClientSize = New-Object System.Drawing.Size(760, 520)
$form.MinimumSize = New-Object System.Drawing.Size(620, 420)
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$form.ShowInTaskbar = $true

$table = New-Object System.Windows.Forms.TableLayoutPanel
$table.Dock = [System.Windows.Forms.DockStyle]::Fill
$table.ColumnCount = 1
$table.RowCount = 5
$table.Padding = New-Object System.Windows.Forms.Padding(10)
$table.RowStyles.Clear()

$hintRow = New-Object System.Windows.Forms.RowStyle
$hintRow.SizeType = [System.Windows.Forms.SizeType]::Absolute
$hintRow.Height = 44
[void]$table.RowStyles.Add($hintRow)

$inputRow = New-Object System.Windows.Forms.RowStyle
$inputRow.SizeType = [System.Windows.Forms.SizeType]::Absolute
$inputRow.Height = 44
[void]$table.RowStyles.Add($inputRow)

$resultsRow = New-Object System.Windows.Forms.RowStyle
$resultsRow.SizeType = [System.Windows.Forms.SizeType]::Percent
$resultsRow.Height = 100
[void]$table.RowStyles.Add($resultsRow)

$logRow = New-Object System.Windows.Forms.RowStyle
$logRow.SizeType = [System.Windows.Forms.SizeType]::Absolute
$logRow.Height = 150
[void]$table.RowStyles.Add($logRow)

$statusRow = New-Object System.Windows.Forms.RowStyle
$statusRow.SizeType = [System.Windows.Forms.SizeType]::Absolute
$statusRow.Height = 24
[void]$table.RowStyles.Add($statusRow)

$hint = New-Object System.Windows.Forms.Label
$hint.Dock = [System.Windows.Forms.DockStyle]::Fill
$hint.Text = "Hotkey: Ctrl+Alt+J`nPerintah: open laragon | find laporan | openpath C:\path | help"
$hint.AutoSize = $false

$inputPanel = New-Object System.Windows.Forms.TableLayoutPanel
$inputPanel.Dock = [System.Windows.Forms.DockStyle]::Fill
$inputPanel.ColumnCount = 2
$inputPanel.RowCount = 1
$inputPanel.ColumnStyles.Clear()

$inputColumn = New-Object System.Windows.Forms.ColumnStyle
$inputColumn.SizeType = [System.Windows.Forms.SizeType]::Percent
$inputColumn.Width = 100
[void]$inputPanel.ColumnStyles.Add($inputColumn)

$buttonColumn = New-Object System.Windows.Forms.ColumnStyle
$buttonColumn.SizeType = [System.Windows.Forms.SizeType]::Absolute
$buttonColumn.Width = 110
[void]$inputPanel.ColumnStyles.Add($buttonColumn)

$cmdBox = New-Object System.Windows.Forms.TextBox
$cmdBox.Dock = [System.Windows.Forms.DockStyle]::Fill
$cmdBox.Font = New-Object System.Drawing.Font('Consolas', 12)
$cmdBox.Margin = New-Object System.Windows.Forms.Padding(0, 4, 8, 4)

$runButton = New-Object System.Windows.Forms.Button
$runButton.Text = 'Jalankan'
$runButton.Dock = [System.Windows.Forms.DockStyle]::Fill
$runButton.Margin = New-Object System.Windows.Forms.Padding(0, 4, 0, 4)

$inputPanel.Controls.Add($cmdBox, 0, 0)
$inputPanel.Controls.Add($runButton, 1, 0)

$resultList = New-Object System.Windows.Forms.ListBox
$resultList.Dock = [System.Windows.Forms.DockStyle]::Fill
$resultList.HorizontalScrollbar = $true
$resultList.Font = New-Object System.Drawing.Font('Consolas', 9)

$logBox = New-Object System.Windows.Forms.TextBox
$logBox.Dock = [System.Windows.Forms.DockStyle]::Fill
$logBox.Multiline = $true
$logBox.ReadOnly = $true
$logBox.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
$logBox.Font = New-Object System.Drawing.Font('Consolas', 9)

$status = New-Object System.Windows.Forms.Label
$status.Dock = [System.Windows.Forms.DockStyle]::Fill
$status.Text = 'Memuat...'

$table.Controls.Add($hint, 0, 0)
$table.Controls.Add($inputPanel, 0, 1)
$table.Controls.Add($resultList, 0, 2)
$table.Controls.Add($logBox, 0, 3)
$table.Controls.Add($status, 0, 4)
$form.Controls.Add($table)

$script:CmdBox = $cmdBox
$script:ResultList = $resultList
$script:LogBox = $logBox
$script:StatusLabel = $status

$executeCurrent = {
  $text = $script:CmdBox.Text
  $script:CmdBox.Clear()
  Invoke-CompanionLine $text
}

$runButton.Add_Click($executeCurrent)
$cmdBox.Add_KeyDown({
  param($sender, $eventArgs)
  if ($eventArgs.KeyCode -eq [System.Windows.Forms.Keys]::Enter) {
    $eventArgs.SuppressKeyPress = $true
    & $executeCurrent
  }
})

$resultList.Add_DoubleClick({
  if ($script:ResultList.SelectedItem) {
    $path = [string]$script:ResultList.SelectedItem
    try {
      Start-Process -FilePath $path
      Write-CompanionLog "Membuka $path"
    } catch {
      Write-CompanionLog "Gagal membuka: $($_.Exception.Message)"
    }
  }
})

$form.Add_HotkeyPressed({
  if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) {
    $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal
  }
  $form.Show()
  $form.Activate()
  $form.BringToFront()
  $script:CmdBox.Focus()
  $script:CmdBox.SelectAll()
  $script:StatusLabel.Text = 'Companion siap. Ketik perintah lalu Enter.'
})

$form.Add_Shown({
  if ($form.HotkeyRegistered) {
    $script:StatusLabel.Text = 'Aktif. Tekan Ctrl+Alt+J dari aplikasi mana pun.'
  } else {
    $script:StatusLabel.Text = "Hotkey gagal didaftarkan (kode $($form.HotkeyError)). Tutup aplikasi lain yang memakai Ctrl+Alt+J."
  }
  Write-CompanionLog 'USB AI Companion siap.'
  Write-CompanionLog 'Perintah: open laragon | find laporan | openpath C:\path | clear | help'
  $script:CmdBox.Focus()
})

if ($UiTest) {
  $null = $form.Handle
  Write-Host "UI-SMOKE OK hotkey=$($form.HotkeyRegistered) error=$($form.HotkeyError)"
  $form.Dispose()
  exit 0
}

[System.Windows.Forms.Application]::Run($form)

