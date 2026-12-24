$ErrorActionPreference='Stop'
chcp 65001 > $null
[Console]::InputEncoding=[Console]::OutputEncoding=$OutputEncoding=[Text.UTF8Encoding]::new($false)
$file='build-temp/android34.zip'
curl.exe --ssl-revoke-best-effort -fsSL --max-time 480 --retry 1 'https://dl.google.com/android/repository/sys-img/google_apis/x86_64-34_r14.zip' -o $file
if((Get-FileHash $file -Algorithm SHA1).Hash -ne 'e0f6c9a0691aa27bd597d0deb1bcfdc943ac8ca7'){throw 'Bad SDK image'}
$dir="$env:ANDROID_HOME/system-images/android-34/google_apis"
if(Test-Path "$dir/x86_64"){throw 'SDK already exists'}
New-Item -ItemType Directory -Force $dir|Out-Null
tar xf $file -C $dir
if($LASTEXITCODE){throw 'Image extraction failed'}
'no'| & "$env:ANDROID_HOME/cmdline-tools/latest/bin/avdmanager.bat" create avd -n YanSiTablet34 -k 'system-images;android-34;google_apis;x86_64' -d pixel_c
if(!$LASTEXITCODE){
Start-Process -WindowStyle Hidden -FilePath "$env:ANDROID_HOME/emulator/emulator.exe" -ArgumentList '-avd YanSiTablet34 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -port 5584' -RedirectStandardError "$env:TEMP/ys34.err" -RedirectStandardOutput "$env:TEMP/ys34.log"
}
