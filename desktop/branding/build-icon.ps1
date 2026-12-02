$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
function RoundRect($g,$color,$x,$y,$w,$h,$r) {
 $p=[Drawing.Drawing2D.GraphicsPath]::new();$d=$r*2
 $p.AddArc($x,$y,$d,$d,180,90);$p.AddArc($x+$w-$d,$y,$d,$d,270,90);$p.AddArc($x+$w-$d,$y+$h-$d,$d,$d,0,90);$p.AddArc($x,$y+$h-$d,$d,$d,90,90);$p.CloseFigure()
 $b=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($color));$g.FillPath($b,$p);$b.Dispose();$p.Dispose()
}
$canvas=[Drawing.Bitmap]::new(1024,1024);$g=[Drawing.Graphics]::FromImage($canvas);$g.SmoothingMode='AntiAlias';$g.ScaleTransform(4,4)
RoundRect $g '#151618' 8 8 240 240 48
$g.TranslateTransform(128,128);$g.RotateTransform(18);$g.TranslateTransform(-128,-128)
RoundRect $g '#F4F4F2' 80 51 30 122 6
RoundRect $g '#B9BBC1' 146 83 30 122 6
$g.Dispose()
$sizes=@(16,24,32,48,64,128,256);$images=@()
foreach($size in $sizes){
 $bmp=[Drawing.Bitmap]::new($size,$size);$draw=[Drawing.Graphics]::FromImage($bmp);$draw.CompositingQuality='HighQuality';$draw.InterpolationMode='HighQualityBicubic';$draw.PixelOffsetMode='HighQuality';$draw.DrawImage($canvas,0,0,$size,$size);$draw.Dispose()
 $stream=[IO.MemoryStream]::new();$bmp.Save($stream,[Drawing.Imaging.ImageFormat]::Png);$images+=,@($stream.ToArray());$stream.Dispose()
 $bmp.Save((Join-Path $PSScriptRoot "app-$size.png"),[Drawing.Imaging.ImageFormat]::Png);if($size -eq 256){$bmp.Save((Join-Path $PSScriptRoot 'app.png'),[Drawing.Imaging.ImageFormat]::Png)};$bmp.Dispose()
}
$canvas.Dispose();$out=[IO.File]::Create((Join-Path $PSScriptRoot 'app.ico'));$w=[IO.BinaryWriter]::new($out)
$w.Write([uint16]0);$w.Write([uint16]1);$w.Write([uint16]$sizes.Count);$offset=6+16*$sizes.Count
for($i=0;$i -lt $sizes.Count;$i++){$dim=if($sizes[$i]-eq 256){0}else{$sizes[$i]};$w.Write([byte]$dim);$w.Write([byte]$dim);$w.Write([byte]0);$w.Write([byte]0);$w.Write([uint16]1);$w.Write([uint16]32);$w.Write([uint32]$images[$i].Length);$w.Write([uint32]$offset);$offset+=$images[$i].Length}
foreach($bytes in $images){$w.Write([byte[]]$bytes)};$w.Dispose()
Write-Output (Join-Path $PSScriptRoot 'app.ico')
