package com.canvas.sjtu.mobile

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.graphics.ImageFormat
import android.hardware.Camera
import android.view.SurfaceHolder
import android.view.SurfaceView
import com.google.zxing.*
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

class MobileTasks:Service() {
    companion object {var stop:((String)->Unit)?=null}
    private val tasks=linkedMapOf<String,String>()
    override fun onBind(i:Intent):IBinder?=null
    override fun onTimeout(startId:Int,fgsType:Int){tasks.keys.toList().forEach{stop?.invoke(it)};stopSelf()}
    override fun onStartCommand(i:Intent?,flags:Int,id:Int):Int {
        val key=i?.getStringExtra("key")?:return START_NOT_STICKY
        when(i.action){
            "cancel" -> {stop?.invoke(key);tasks.remove(key)}
            "done" -> tasks.remove(key)
            else -> tasks[key]=i.getStringExtra("phase")?:"正在生成"
        }
        if(tasks.isEmpty()){stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();return START_NOT_STICKY}
        val current=tasks.keys.last()
        val channel="yansi_work"
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(channel,"砚思任务",NotificationManager.IMPORTANCE_LOW))
        val cancel=PendingIntent.getService(this,1,Intent(this,MobileTasks::class.java).setAction("cancel").putExtra("key",current),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val launch=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
        val n=Notification.Builder(this,channel).setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("砚思 · ${tasks.size} 项任务").setContentText(tasks[current])
            .setProgress(0,0,true).setOnlyAlertOnce(true).setOngoing(true).setContentIntent(launch)
            .addAction(Notification.Action.Builder(null,"停止当前任务",cancel).build()).build()
        startForeground(2197,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        return START_NOT_STICKY
    }
}

@Suppress("DEPRECATION")
class PairScanner:Activity(),SurfaceHolder.Callback {
    private var camera:Camera?=null
    private var opening=false
    private var previewHolder:SurfaceHolder?=null
    override fun onCreate(state:android.os.Bundle?){
        super.onCreate(state)
        window.decorView.setBackgroundColor(android.graphics.Color.parseColor("#111113"))
        val root=android.widget.FrameLayout(this).apply{setBackgroundColor(android.graphics.Color.parseColor("#111113"))}
        val preview=SurfaceView(this)
        root.addView(preview,android.widget.FrameLayout.LayoutParams(-1,-1))
        preview.holder.addCallback(this)
        val overlay=object:android.view.View(this){
            private val shade=android.graphics.Paint().apply{color=0x99000000.toInt()}
            private val frame=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{color=android.graphics.Color.parseColor("#e06b4c");style=android.graphics.Paint.Style.STROKE;strokeWidth=4f}
            override fun onDraw(canvas:android.graphics.Canvas){
                super.onDraw(canvas)
                val side=minOf(width,height)*0.68f
                val left=(width-side)/2f;val top=(height-side)/2f;val right=left+side;val bottom=top+side
                canvas.drawRect(0f,0f,width.toFloat(),top,shade)
                canvas.drawRect(0f,bottom,width.toFloat(),height.toFloat(),shade)
                canvas.drawRect(0f,top,left,bottom,shade)
                canvas.drawRect(right,top,width.toFloat(),bottom,shade)
                canvas.drawRoundRect(left,top,right,bottom,18f,18f,frame)
            }
        }
        root.addView(overlay,android.widget.FrameLayout.LayoutParams(-1,-1))
        val density=resources.displayMetrics.density
        root.addView(android.widget.TextView(this).apply{
            text="将二维码放入框内";textSize=17f;setTextColor(android.graphics.Color.WHITE);gravity=android.view.Gravity.CENTER
        },android.widget.FrameLayout.LayoutParams(-1,-2,android.view.Gravity.TOP).apply{topMargin=(120*density).toInt()})
        root.addView(android.widget.Button(this).apply{
            text="取消";setTextColor(android.graphics.Color.WHITE);setBackgroundColor(0x66000000)
            setOnClickListener{setResult(RESULT_CANCELED);finish()}
        },android.widget.FrameLayout.LayoutParams(-2,-2,android.view.Gravity.BOTTOM or android.view.Gravity.CENTER_HORIZONTAL).apply{bottomMargin=(36*density).toInt()})
        setContentView(root)
    }
    override fun surfaceCreated(holder:SurfaceHolder){
        previewHolder=holder
        if(opening)return
        opening=true
        try {
            val c=Camera.open()
            camera=c
            c.setDisplayOrientation((450-windowManager.defaultDisplay.rotation*90)%360)
            val params=c.parameters
            params.previewFormat=ImageFormat.NV21
            if(params.supportedFocusModes.contains("continuous-picture"))params.focusMode="continuous-picture"
            c.parameters=params
            c.setPreviewDisplay(holder)
            var last=0L
            c.setPreviewCallback { bytes,cam ->
                val now=android.os.SystemClock.elapsedRealtime()
                if(now-last<250 || isFinishing)return@setPreviewCallback
                last=now
                val size=cam.parameters.previewSize
                val src=PlanarYUVLuminanceSource(bytes,size.width,size.height,0,0,size.width,size.height,false)
                val text=runCatching{QRCodeReader().decode(BinaryBitmap(HybridBinarizer(src))).text}.getOrNull()
                if(text!=null && text.startsWith("YS1:")){
                    setResult(RESULT_OK,Intent().putExtra("code",text));finish()
                }
            }
            c.startPreview()
        }catch(e:Exception){
            releaseCamera()
            android.widget.Toast.makeText(this,"相机打开失败，请检查相机权限",android.widget.Toast.LENGTH_LONG).show()
            setResult(RESULT_CANCELED,Intent().putExtra("error","camera_open_failed"))
            finish()
        }finally{opening=false}
    }
    override fun surfaceChanged(h:SurfaceHolder,f:Int,w:Int,height:Int){}
    private fun releaseCamera(){
        val c=camera;camera=null
        if(c!=null){
            runCatching{c.setPreviewCallback(null)}
            runCatching{c.stopPreview()}
            runCatching{c.release()}
        }
    }
    override fun onResume(){super.onResume();val holder=previewHolder;if(camera==null&&!isFinishing&&holder?.surface?.isValid==true)surfaceCreated(holder)}
    override fun onPause(){releaseCamera();super.onPause()}
    override fun surfaceDestroyed(holder:SurfaceHolder){if(previewHolder===holder)previewHolder=null;releaseCamera()}
    override fun onDestroy(){releaseCamera();super.onDestroy()}
}
