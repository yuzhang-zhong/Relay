param([Parameter(Mandatory=$true)][string]$ExePath,[string]$IconPath=(Join-Path $PSScriptRoot 'app.ico'))
$ErrorActionPreference='Stop'
$resolvedExe=(Resolve-Path -LiteralPath $ExePath).Path
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if(!$resolvedExe.StartsWith($projectRoot+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'The executable must be inside the DJ Board project.'}
if([IO.Path]::GetExtension($resolvedExe)-ne '.exe'){throw 'Expected an EXE file.'}
if(Get-Process -Name 'DJ Board' -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $resolvedExe}){throw 'Close DJ Board before updating the executable icon.'}
$icon=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $IconPath).Path)
if([BitConverter]::ToUInt16($icon,0)-ne 0 -or [BitConverter]::ToUInt16($icon,2)-ne 1){throw 'Invalid ICO header.'}
$count=[BitConverter]::ToUInt16($icon,4)
if($count -lt 1 -or $count -gt 32){throw 'Unsupported ICO entry count.'}
if(-not ('DJIconResource' -as [type])){Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DJIconResource {
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] public static extern IntPtr BeginUpdateResource(string path,bool deleteExisting);
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] public static extern bool UpdateResource(IntPtr handle,IntPtr type,IntPtr name,ushort language,byte[] data,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] public static extern bool EndUpdateResource(IntPtr handle,bool discard);
}
'@}
$backup=$resolvedExe+'.before-branding.bak'
if(!(Test-Path -LiteralPath $backup)){Copy-Item -LiteralPath $resolvedExe -Destination $backup}
$group=[IO.MemoryStream]::new();$writer=[IO.BinaryWriter]::new($group)
$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]$count)
$entries=@()
for($i=0;$i -lt $count;$i++){
 $entry=6+16*$i;$length=[BitConverter]::ToUInt32($icon,$entry+8);$offset=[BitConverter]::ToUInt32($icon,$entry+12)
 if($offset+$length -gt $icon.Length){throw 'Invalid ICO payload range.'}
 $payload=[byte[]]::new($length);[Array]::Copy($icon,$offset,$payload,0,$length);$id=5000+$i
 for($j=0;$j -lt 12;$j++){$writer.Write([byte]$icon[$entry+$j])};$writer.Write([uint16]$id)
 $entries+=@{Id=$id;Bytes=$payload}
}
$writer.Flush();$groupBytes=$group.ToArray();$writer.Dispose()
$handle=[DJIconResource]::BeginUpdateResource($resolvedExe,$false)
if($handle -eq [IntPtr]::Zero){throw "BeginUpdateResource failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"}
try{
 foreach($entry in $entries){if(![DJIconResource]::UpdateResource($handle,[IntPtr]3,[IntPtr]$entry.Id,0,$entry.Bytes,$entry.Bytes.Length)){throw 'Writing icon image failed.'}}
 if(![DJIconResource]::UpdateResource($handle,[IntPtr]14,[IntPtr]1,0,$groupBytes,$groupBytes.Length)){throw 'Writing icon group failed.'}
 if(![DJIconResource]::EndUpdateResource($handle,$false)){throw 'Committing icon resources failed.'};$handle=[IntPtr]::Zero
}finally{if($handle -ne [IntPtr]::Zero){[void][DJIconResource]::EndUpdateResource($handle,$true)}}
Write-Output "Embedded icon: $resolvedExe"
