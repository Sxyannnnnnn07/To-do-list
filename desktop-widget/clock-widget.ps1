# Native Windows 11 Layered Transparent Clock Widget (WPF)
# Uses true Win32 WS_EX_LAYERED transparency — 100% immune to Electron/Chromium blur titlebar bug!
# Controlled via STDIN JSON commands from main.js: theme | pin | show | hide | quit

param(
  [string]$StateFile = "",
  [string]$Theme = "dark",
  [string]$Pinned = "false",
  [double]$InitX = 400,
  [double]$InitY = 28,
  [double]$InitW = 320,
  [double]$InitH = 148
)

[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        ShowInTaskbar="False"
        ResizeMode="NoResize"
        SizeToContent="Manual">
  <Grid x:Name="RootGrid" Background="#01000000" Margin="6">
    <!-- Subtle Hover Controls (Invisible until mouse hovers) -->
    <Border x:Name="HoverBar"
            HorizontalAlignment="Right"
            VerticalAlignment="Top"
            CornerRadius="9"
            Padding="4,2"
            Opacity="0"
            Panel.ZIndex="10"
            Background="#B813161E"
            BorderBrush="#26FFFFFF"
            BorderThickness="1">
      <StackPanel Orientation="Horizontal">
        <Button x:Name="BtnPin" Content="&#xE718;" FontFamily="Segoe MDL2 Assets" FontSize="11"
                Width="24" Height="22" Background="Transparent" Foreground="#CBD5E1" BorderThickness="0" Cursor="Hand" ToolTip="ปักหมุดลอยบนสุด"/>
        <Button x:Name="BtnSizeDown" Content="-" FontFamily="Segoe UI" FontWeight="Bold" FontSize="13"
                Width="22" Height="22" Background="Transparent" Foreground="#CBD5E1" BorderThickness="0" Cursor="Hand" ToolTip="ย่อขนาดนาฬิกา"/>
        <Button x:Name="BtnSizeUp" Content="+" FontFamily="Segoe UI" FontWeight="Bold" FontSize="13"
                Width="22" Height="22" Background="Transparent" Foreground="#CBD5E1" BorderThickness="0" Cursor="Hand" ToolTip="ขยายขนาดนาฬิกา"/>
        <Button x:Name="BtnHide" Content="&#xE921;" FontFamily="Segoe MDL2 Assets" FontSize="10"
                Width="24" Height="22" Background="Transparent" Foreground="#CBD5E1" BorderThickness="0" Cursor="Hand" ToolTip="ซ่อนนาฬิกา"/>
      </StackPanel>
    </Border>

    <Viewbox Stretch="Uniform" HorizontalAlignment="Left" VerticalAlignment="Center" Margin="6,8,10,6">
      <StackPanel Orientation="Vertical">
        <TextBlock x:Name="TxtGreeting"
                   Text="สวัสดีตอนดึก"
                   FontFamily="Leelawadee UI, Segoe UI"
                   FontSize="15"
                   FontWeight="SemiBold"
                   Foreground="#818CF8"
                   Margin="2,0,0,2">
          <TextBlock.Effect>
            <DropShadowEffect BlurRadius="10" ShadowDepth="1" Opacity="0.55" Color="#000000"/>
          </TextBlock.Effect>
        </TextBlock>

        <StackPanel Orientation="Horizontal" VerticalAlignment="Bottom">
          <TextBlock x:Name="TxtHour"
                     Text="00"
                     FontFamily="Segoe UI Variable Display, Segoe UI"
                     FontSize="66"
                     FontWeight="Bold"
                     Foreground="#FFFFFF"
                     LineHeight="66">
            <TextBlock.Effect>
              <DropShadowEffect BlurRadius="16" ShadowDepth="2" Opacity="0.6" Color="#000000"/>
            </TextBlock.Effect>
          </TextBlock>
          <TextBlock x:Name="TxtColon"
                     Text=":"
                     FontFamily="Segoe UI Variable Display, Segoe UI"
                     FontSize="58"
                     FontWeight="Bold"
                     Foreground="#818CF8"
                     Margin="2,-4,2,0">
            <TextBlock.Effect>
              <DropShadowEffect BlurRadius="14" ShadowDepth="2" Opacity="0.55" Color="#000000"/>
            </TextBlock.Effect>
          </TextBlock>
          <TextBlock x:Name="TxtMin"
                     Text="00"
                     FontFamily="Segoe UI Variable Display, Segoe UI"
                     FontSize="66"
                     FontWeight="Bold"
                     Foreground="#FFFFFF"
                     LineHeight="66">
            <TextBlock.Effect>
              <DropShadowEffect BlurRadius="16" ShadowDepth="2" Opacity="0.6" Color="#000000"/>
            </TextBlock.Effect>
          </TextBlock>
          <TextBlock x:Name="TxtSec"
                     Text="00"
                     FontFamily="Segoe UI Variable Display, Segoe UI"
                     FontSize="22"
                     FontWeight="SemiBold"
                     Foreground="#99F8FAFC"
                     VerticalAlignment="Bottom"
                     Margin="8,0,0,10">
            <TextBlock.Effect>
              <DropShadowEffect BlurRadius="10" ShadowDepth="1" Opacity="0.5" Color="#000000"/>
            </TextBlock.Effect>
          </TextBlock>
        </StackPanel>

        <TextBlock x:Name="TxtDate"
                   Text="วันอังคารที่ 29 ธันวาคม 2569"
                   FontFamily="Leelawadee UI, Segoe UI"
                   FontSize="16"
                   FontWeight="Medium"
                   Foreground="#D8F8FAFC"
                   Margin="2,4,0,0">
          <TextBlock.Effect>
            <DropShadowEffect BlurRadius="12" ShadowDepth="1" Opacity="0.55" Color="#000000"/>
          </TextBlock.Effect>
        </TextBlock>
      </StackPanel>
    </Viewbox>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
$win = [Windows.Markup.XamlReader]::Load($reader)

$win.Left = $InitX
$win.Top = $InitY
$win.Width = [Math]::Max(200, $InitW)
$win.Height = [Math]::Max(100, $InitH)
$win.Topmost = ($Pinned -eq "true")

$rootGrid = $win.FindName("RootGrid")
$hoverBar = $win.FindName("HoverBar")
$btnPin = $win.FindName("BtnPin")
$btnSizeDown = $win.FindName("BtnSizeDown")
$btnSizeUp = $win.FindName("BtnSizeUp")
$btnHide = $win.FindName("BtnHide")
$txtGreeting = $win.FindName("TxtGreeting")
$txtHour = $win.FindName("TxtHour")
$txtColon = $win.FindName("TxtColon")
$txtMin = $win.FindName("TxtMin")
$txtSec = $win.FindName("TxtSec")
$txtDate = $win.FindName("TxtDate")

$thaiDays = @("วันอาทิตย์","วันจันทร์","วันอังคาร","วันพุธ","วันพฤหัสบดี","วันศุกร์","วันเสาร์")
$thaiMonths = @("มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม")

$brushConv = New-Object System.Windows.Media.BrushConverter
$script:currentTheme = $Theme

function Apply-ClockTheme($t) {
  $script:currentTheme = $t
  if ($t -eq "light") {
    $txtHour.Foreground = $brushConv.ConvertFromString("#14161B")
    $txtMin.Foreground = $brushConv.ConvertFromString("#14161B")
    $txtColon.Foreground = $brushConv.ConvertFromString("#4F46E5")
    $txtSec.Foreground = $brushConv.ConvertFromString("#64748B")
    $txtGreeting.Foreground = $brushConv.ConvertFromString("#4F46E5")
    $txtDate.Foreground = $brushConv.ConvertFromString("#334155")
    $hoverBar.Background = $brushConv.ConvertFromString("#D8FFFFFF")
    $hoverBar.BorderBrush = $brushConv.ConvertFromString("#220F172A")
    $btnPin.Foreground = $brushConv.ConvertFromString("#334155")
    $btnSizeDown.Foreground = $brushConv.ConvertFromString("#334155")
    $btnSizeUp.Foreground = $brushConv.ConvertFromString("#334155")
    $btnHide.Foreground = $brushConv.ConvertFromString("#334155")
  } else {
    $txtHour.Foreground = $brushConv.ConvertFromString("#FFFFFF")
    $txtMin.Foreground = $brushConv.ConvertFromString("#FFFFFF")
    $txtColon.Foreground = $brushConv.ConvertFromString("#818CF8")
    $txtSec.Foreground = $brushConv.ConvertFromString("#99F8FAFC")
    $txtGreeting.Foreground = $brushConv.ConvertFromString("#818CF8")
    $txtDate.Foreground = $brushConv.ConvertFromString("#DCF8FAFC")
    $hoverBar.Background = $brushConv.ConvertFromString("#B813161E")
    $hoverBar.BorderBrush = $brushConv.ConvertFromString("#26FFFFFF")
    $btnPin.Foreground = $brushConv.ConvertFromString("#CBD5E1")
    $btnSizeDown.Foreground = $brushConv.ConvertFromString("#CBD5E1")
    $btnSizeUp.Foreground = $brushConv.ConvertFromString("#CBD5E1")
    $btnHide.Foreground = $brushConv.ConvertFromString("#CBD5E1")
  }
  if ($win.Topmost) {
    $btnPin.Foreground = $brushConv.ConvertFromString("#818CF8")
  }
}

function Emit-Event($obj) {
  try {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  } catch {}
}

function Emit-Bounds {
  Emit-Event @{
    type = "bounds"
    x = [int][Math]::Round($win.Left)
    y = [int][Math]::Round($win.Top)
    width = [int][Math]::Round($win.Width)
    height = [int][Math]::Round($win.Height)
  }
}

$script:colonDim = $false
function Update-ClockText {
  $now = Get-Date
  $h = $now.Hour
  $txtHour.Text = $h.ToString("00")
  $txtMin.Text = $now.Minute.ToString("00")
  $txtSec.Text = $now.Second.ToString("00")
  $script:colonDim = -not $script:colonDim
  $txtColon.Opacity = if ($script:colonDim) { 0.45 } else { 1.0 }

  $dayName = $thaiDays[[int]$now.DayOfWeek]
  $monthName = $thaiMonths[$now.Month - 1]
  $beYear = $now.Year + 543
  $txtDate.Text = "$dayName" + "ที่ $($now.Day) $monthName $beYear"

  if ($h -ge 5 -and $h -lt 12) { $txtGreeting.Text = "สวัสดีตอนเช้า" }
  elseif ($h -ge 12 -and $h -lt 17) { $txtGreeting.Text = "สวัสดีตอนบ่าย" }
  elseif ($h -ge 17 -and $h -lt 21) { $txtGreeting.Text = "สวัสดีตอนเย็น" }
  else { $txtGreeting.Text = "สวัสดีตอนดึก" }
}

# Hover fade for mini controls
$rootGrid.Add_MouseEnter({ $hoverBar.Opacity = 1 })
$rootGrid.Add_MouseLeave({ $hoverBar.Opacity = 0 })

# Smooth native Windows DragMove anywhere on the clock
$rootGrid.Add_MouseLeftButtonDown({
  param($s, $e)
  if ($e.OriginalSource -is [System.Windows.Controls.Button]) { return }
  try {
    $win.DragMove()
    Emit-Bounds
  } catch {}
})

$btnPin.Add_Click({
  $win.Topmost = -not $win.Topmost
  Apply-ClockTheme $script:currentTheme
  Emit-Event @{ type = "pin"; value = [bool]$win.Topmost }
})

$btnSizeUp.Add_Click({
  $win.Width = [Math]::Min(640, $win.Width + 36)
  $win.Height = [Math]::Min(320, [Math]::Round($win.Width * 0.47))
  Emit-Bounds
})

$btnSizeDown.Add_Click({
  $win.Width = [Math]::Max(200, $win.Width - 36)
  $win.Height = [Math]::Max(100, [Math]::Round($win.Width * 0.47))
  Emit-Bounds
})

$btnHide.Add_Click({
  $win.Hide()
  Emit-Event @{ type = "hide" }
})

# 1-second WPF DispatcherTimer
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(1)
$timer.Add_Tick({ Update-ClockText })
$timer.Start()

Apply-ClockTheme $Theme
Update-ClockText

# Background thread reading STDIN commands from Electron main.js
$stdinTask = [System.Threading.Tasks.Task]::Run([Action]{
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $cmd = $line.Trim()
    if (-not $cmd) { continue }
    $win.Dispatcher.Invoke([Action]{
      if ($cmd -eq "quit") {
        $win.Close()
      } elseif ($cmd -eq "show") {
        $win.Show()
      } elseif ($cmd -eq "hide") {
        $win.Hide()
      } elseif ($cmd -eq "theme:dark") {
        Apply-ClockTheme "dark"
      } elseif ($cmd -eq "theme:light") {
        Apply-ClockTheme "light"
      } elseif ($cmd -eq "pin:true") {
        $win.Topmost = $true
        Apply-ClockTheme $script:currentTheme
      } elseif ($cmd -eq "pin:false") {
        $win.Topmost = $false
        Apply-ClockTheme $script:currentTheme
      }
    })
    if ($cmd -eq "quit") { break }
  }
})

$null = $win.ShowDialog()
