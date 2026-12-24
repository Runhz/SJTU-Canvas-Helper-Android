param([switch]$Release, [switch]$ResolveDependencies)
$networkArgs=@()
if(!$ResolveDependencies){$networkArgs+='--offline'}
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
chcp 65001 > $null
[Console]::InputEncoding=[Console]::OutputEncoding=$OutputEncoding=[Text.UTF8Encoding]::new($false)
$env:GRADLE_USER_HOME='D:/DevTools/android/user-data/gradle'
$env:TEMP=$env:TMP=(Resolve-Path "$PSScriptRoot/../build-temp").Path
$env:NDK_HOME="$env:ANDROID_HOME/ndk/28.2.13676358"
Set-Location "$PSScriptRoot/../src-tauri/gen/android"
$abis='x86_64';$arch='x86_64';$target='x86_64';$variant='Debug'
if($Release){
  $variant='Release';$abis+=',arm64-v8a';$arch+=',arm64';$target+=',aarch64'
  $key="$env:LOCALAPPDATA/YanSiMobileSigning"
  if(!$env:CANVAS_KEYSTORE_PATH){$env:CANVAS_KEYSTORE_PATH="$key/release.p12"}
  if(!$env:CANVAS_KEY_ALIAS){$env:CANVAS_KEY_ALIAS='yansi'}
  if(!(Test-Path -LiteralPath $env:CANVAS_KEYSTORE_PATH)){throw 'Release signing key is missing. Refusing to generate a new identity; restore the original keystore.'}
  if(!$env:CANVAS_KEYSTORE_PASSWORD -or !$env:CANVAS_KEY_PASSWORD){
    if(!(Test-Path -LiteralPath "$key/pass.dpapi")){throw 'Signing password store is missing; refusing to create a new key.'}
    $pass=ConvertTo-SecureString ([IO.File]::ReadAllText("$key/pass.dpapi"))
    $env:CANVAS_KEY_PASSWORD=$env:CANVAS_KEYSTORE_PASSWORD=[Net.NetworkCredential]::new('',$pass).Password
  }
}
foreach($abi in $abis.Split(',')){
  $triple=if($abi -eq 'arm64-v8a'){'aarch64'}else{'x86_64'}
  $soSource="../../target/$triple-linux-android/release/libcanvas_mobile.so"
  $distIndex=Resolve-Path "$PSScriptRoot/../demo/dist/index.html" -ErrorAction SilentlyContinue
  if($distIndex){
    $soItem=Get-Item $soSource -ErrorAction SilentlyContinue
    if(!$soItem){throw "Missing prebuilt Rust library $soSource. Build it before packaging."}
    $distAssets=Get-ChildItem "$PSScriptRoot/../demo/dist/assets" -File -ErrorAction SilentlyContinue
    $newestDist=@($distIndex)+@($distAssets) | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if($soItem.LastWriteTime -lt $newestDist.LastWriteTime){
      throw "Stale prebuilt Rust library for $abi ($($soItem.LastWriteTime)) is older than demo/dist ($($newestDist.LastWriteTime)). Tauri embeds frontend assets inside libcanvas_mobile.so; rebuild the .so before running apk.ps1."
    }
  }
  $dir="app/src/main/jniLibs/$abi"
  New-Item -ItemType Directory -Force $dir|Out-Null
  Copy-Item $soSource $dir -Force
}
try{
 & D:/DevTools/android/gradle-8.13/bin/gradle.bat "assembleUniversal$variant" '-PcanvasPrebuiltRust=true' "-PabiList=$abis" "-ParchList=$arch" "-PtargetList=$target" @networkArgs --console plain --max-workers=4 -I D:/DevTools/android/google-maven.init.gradle
}finally{
 Remove-Item Env:CANVAS_KEY_PASSWORD,Env:CANVAS_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
}
