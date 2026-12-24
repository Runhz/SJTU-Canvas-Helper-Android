-keep class com.canvas.sjtu.mobile.** { *; }
-keep class app.tauri.** { *; }
# Tauri initializes Jackson enums reflectively during activity startup.
-keep enum com.fasterxml.jackson.** { *; }
