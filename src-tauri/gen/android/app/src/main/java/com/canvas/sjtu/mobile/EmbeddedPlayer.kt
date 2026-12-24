package com.canvas.sjtu.mobile

import android.app.Dialog
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt

/** One native player stays attached to the learning page and is reparented for fullscreen. */
class EmbeddedPlayer(private val activity:MainActivity){
    private val decor get()=activity.window.decorView as ViewGroup
    private var host:LinearLayout?=null
    private var primary:ExoPlayer?=null
    private var secondary:ExoPlayer?=null
    private var primaryView:PlayerView?=null
    private var secondaryView:PlayerView?=null
    private var dialog:Dialog?=null
    private var fullControls:FullscreenControls?=null
    private var studyLayout:FullscreenStudyLayout?=null
    private var fullWrapper:LinearLayout?=null
    private var chromeRow:LinearLayout?=null
    private var chromePanel:LinearLayout?=null
    private fun showControls(visible:Boolean){
        val panel=chromePanel?:return
        panel.animate().cancel()
        if(visible)panel.visibility=View.VISIBLE
        panel.animate().alpha(if(visible)1f else 0f).setDuration(155L).withEndAction{
            if(!visible)panel.visibility=View.INVISIBLE
        }.start()
    }
    private var slidePage:FullscreenSlides?=null
    private var slideSelection:FullscreenSlides.Selection?=null
    private var fullSeek:android.widget.SeekBar?=null
    private var fullTime:TextView?=null
    private var seeking=false
    private var captionView:TextView?=null
    private var captionsEnabled=activity.getSharedPreferences("playback",0).getBoolean("captions-enabled",false)
    private var holdSpeed:HoldSpeed?=null
    private var heldSpeed=1f
    private var holdMessage:TextView?=null
    private var args=JSONObject()
    private var rect=JSONObject()
    private var account=""
    private var index=0
    // Keep dialog occlusion independent of geometry and player lifetime. A late
    // open/layout callback must not put native video back above a web dialog.
    private var uiOccluded=false
    private var inlineVisible=true
    private var lastSavedAt=0L
    private var oldOrientation=ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    private val handler=android.os.Handler(android.os.Looper.getMainLooper())
    private var pausedByLifecycle=false
    private var wasPlayingBeforeOcclusion=false
    private var fullscreenHiddenByOcclusion=false
    private var cameraOverlay:FrameLayout?=null
    private var cameraOverlayPlayer:ExoPlayer?=null
    private var cameraOverlayListener:Player.Listener?=null
    private var cameraOverlayTimeout:Runnable?=null
    private var dualFadeTimeout:Runnable?=null
    private var dualClosing=false
    private val sync=object:Runnable{override fun run(){val main=primary;val other=secondary;if(main!=null&&other!=null){if(abs(main.currentPosition-other.currentPosition)>1200)other.seekTo(main.currentPosition);other.playWhenReady=main.playWhenReady&&!uiOccluded;other.setPlaybackSpeed(main.playbackParameters.speed)};if(android.os.SystemClock.elapsedRealtime()-lastSavedAt>=5000)savePlayback();updateProgress();slidePage?.updatePosition(primary?.currentPosition?:0);updateCaptions();handler.postDelayed(this,1000)}}
    fun open(value:JSONObject,accountId:String){
        close();args=value;account=accountId;rect=value.getJSONObject("rect");index=0
        val root=LinearLayout(activity).apply{orientation=LinearLayout.VERTICAL;setBackgroundColor(Color.rgb(25,30,24))}
        val screens=LinearLayout(activity).apply{orientation=LinearLayout.HORIZONTAL}
        primaryView=android.view.LayoutInflater.from(activity).inflate(R.layout.lecture_player,null,false) as PlayerView;secondaryView=(android.view.LayoutInflater.from(activity).inflate(R.layout.lecture_player,null,false) as PlayerView).apply{visibility=View.GONE;useController=false}
        screens.addView(primaryView,LinearLayout.LayoutParams(0,-1,1f));screens.addView(secondaryView,LinearLayout.LayoutParams(0,-1,1f));root.addView(screens,LinearLayout.LayoutParams(-1,0,1f))
        root.clipToOutline=true
        root.outlineProvider=object:android.view.ViewOutlineProvider(){override fun getOutline(view:View,outline:android.graphics.Outline){outline.setRoundRect(0,0,view.width,view.height,if(dialog==null)22*activity.resources.displayMetrics.density else 0f)}}
        root.setBackgroundColor(if(isDarkTheme())Color.rgb(28,26,24)else Color.rgb(247,245,241))
        host=root;decor.addView(root)
        primaryView?.useController=false;primaryView?.setControllerAutoShow(false);primaryView?.controllerShowTimeoutMs=1800;primaryView?.hideController()
        holdMessage=TextView(activity).apply{text="2× 加速中";textSize=13f;setTextColor(Color.WHITE);gravity=Gravity.CENTER;setPadding(20,10,20,10);background=android.graphics.drawable.GradientDrawable().apply{setColor(0xdd202124.toInt());cornerRadius=24f};visibility=View.GONE}
        captionView=TextView(activity).apply{textSize=16f;setTextColor(Color.WHITE);gravity=Gravity.CENTER;setShadowLayer(3f,0f,1f,Color.BLACK);setPadding(14,7,14,7);setBackgroundColor(0xa6202020.toInt());visibility=View.GONE}
        primaryView?.overlayFrameLayout?.addView(captionView,FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM).apply{setMargins(12,0,12,12)})
        primaryView?.overlayFrameLayout?.addView(holdMessage,FrameLayout.LayoutParams(-2,-2,Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply{topMargin=(12*activity.resources.displayMetrics.density).roundToInt()})
        holdSpeed=HoldSpeed(primaryView!!,{heldSpeed=primary?.playbackParameters?.speed?:1f;primary?.setPlaybackSpeed(2f);secondary?.setPlaybackSpeed(2f);holdMessage?.visibility=View.VISIBLE},{primary?.setPlaybackSpeed(heldSpeed);secondary?.setPlaybackSpeed(heldSpeed);holdMessage?.visibility=View.GONE},{val stage=studyLayout;if(dialog!=null&&stage!=null)stage.onVideoTap()else findWeb(decor)?.evaluateJavascript("window.dispatchEvent(new CustomEvent('yansi-playback-tap',{detail:"+JSONObject.quote(args.optString("ownerId"))+"}))",null)})

        val saved=activity.getSharedPreferences("playback",0)
        index=saved.getInt(positionKey()+":camera",0).coerceIn(0,args.getJSONArray("tracks").length()-1)
        primary=makePlayer(index);primaryView?.player=primary
        primary?.seekTo(if(value.has("positionMs"))value.optLong("positionMs").coerceAtLeast(0)else saved.getLong(positionKey(),0));primary?.setPlaybackSpeed(saved.getFloat(positionKey()+":speed",1f).coerceIn(.5f,3f))
        primary?.playWhenReady=value.optBoolean("autoplay",true)&&!uiOccluded
        if(saved.getBoolean(positionKey()+":dual",false)&&args.getJSONArray("tracks").length()>1)control(JSONObject().put("action","dual"))
        layout(rect,value.optBoolean("visible",true));handler.post(sync)
    }
    private fun makePlayer(trackIndex:Int):ExoPlayer{
        val player=ExoPlayer.Builder(activity).setMediaSourceFactory(mediaSourceFactory(trackIndex)).build()
        player.addListener(object:Player.Listener{override fun onIsPlayingChanged(isPlaying:Boolean){updateControls()}
            override fun onPlaybackParametersChanged(parameters:androidx.media3.common.PlaybackParameters){updateControls()}
            override fun onPositionDiscontinuity(oldPosition:Player.PositionInfo,newPosition:Player.PositionInfo,reason:Int){if(primary===player)slidePage?.updatePosition(newPosition.positionMs)}
            override fun onPlayerError(error:PlaybackException){android.widget.Toast.makeText(activity,if(trackIndex!=index)"副机位无法解码，请使用机位切换" else "播放失败，请刷新地址或重新登录",android.widget.Toast.LENGTH_LONG).show();if(trackIndex!=index)stopSecondary()}})
        player.setMediaItem(buildMediaItem(trackIndex));player.prepare();return player
    }
    private fun isDarkTheme():Boolean=activity.getSharedPreferences("appearance",0).getBoolean("dark",false)
    fun applyAppearance(dark:Boolean){host?.setBackgroundColor(if(dark)Color.rgb(28,26,24)else Color.rgb(247,245,241))}
    private fun mediaSourceFactory(trackIndex:Int):DefaultMediaSourceFactory{
        val track=args.getJSONArray("tracks").getJSONObject(trackIndex)
        val headers=mutableMapOf<String,String>();track.optJSONObject("headers")?.let{for(k in it.keys())headers[k]=it.getString(k)}
        return DefaultMediaSourceFactory(DefaultHttpDataSource.Factory().setDefaultRequestProperties(headers).setUserAgent("CanvasMobile/0.2"))
    }
    private fun buildMediaItem(i:Int):MediaItem{
        val track=args.getJSONArray("tracks").getJSONObject(i)
        val uri=Uri.parse(track.getString("url"));require(uri.scheme=="https")
        return MediaItem.fromUri(uri)
    }
    private fun setPlayerTrack(player:ExoPlayer,trackIndex:Int,positionMs:Long){
        val item=buildMediaItem(trackIndex)
        player.setMediaSource(mediaSourceFactory(trackIndex).createMediaSource(item),positionMs.coerceAtLeast(0))
        player.prepare()
    }
    private fun clearCameraOverlay(){
        cameraOverlayTimeout?.let{handler.removeCallbacks(it)};cameraOverlayTimeout=null
        val player=cameraOverlayPlayer;val listener=cameraOverlayListener
        if(player!=null&&listener!=null)player.removeListener(listener)
        cameraOverlayPlayer=null;cameraOverlayListener=null
        val overlay=cameraOverlay;cameraOverlay=null
        overlay?.animate()?.cancel()
        (overlay?.parent as? ViewGroup)?.removeView(overlay)
    }
    private fun showCameraOverlay(){
        clearCameraOverlay()
        val player=primary?:return
        val overlay=FrameLayout(activity).apply{setBackgroundColor(0x88000000.toInt());alpha=0f;isClickable=false}
        val column=LinearLayout(activity).apply{orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER}
        column.addView(android.widget.ProgressBar(activity),FrameLayout.LayoutParams(-2,-2,Gravity.CENTER_HORIZONTAL))
        column.addView(TextView(activity).apply{text="切换机位…";textSize=14f;setTextColor(Color.WHITE);setPadding(0,16,0,0)},LinearLayout.LayoutParams(-2,-2))
        overlay.addView(column,FrameLayout.LayoutParams(-2,-2,Gravity.CENTER))
        val container=primaryView?.overlayFrameLayout?:return
        container.addView(overlay,FrameLayout.LayoutParams(-1,-1))
        cameraOverlay=overlay
        overlay.animate().alpha(1f).setDuration(150L).start()
        lateinit var listener:Player.Listener
        var finished=false
        val finish=Runnable{
            if(finished)return@Runnable;finished=true
            cameraOverlayTimeout?.let{handler.removeCallbacks(it)};cameraOverlayTimeout=null
            player.removeListener(listener)
            cameraOverlayListener=null;cameraOverlayPlayer=null
            if(cameraOverlay===overlay)cameraOverlay=null
            overlay.animate().cancel()
            overlay.animate().alpha(0f).setDuration(150L).withEndAction{(overlay.parent as? ViewGroup)?.removeView(overlay)}.start()
        }
        listener=object:Player.Listener{override fun onRenderedFirstFrame(){finish.run()}}
        cameraOverlayPlayer=player;cameraOverlayListener=listener
        player.addListener(listener)
        val timeout=Runnable{finish.run()};cameraOverlayTimeout=timeout;handler.postDelayed(timeout,2500L)
    }
    private fun findWeb(view:View):WebView?{if(view is WebView)return view;if(view is ViewGroup)for(i in 0 until view.childCount){findWeb(view.getChildAt(i))?.let{return it}};return null}
    fun layout(value:JSONObject,visible:Boolean){
        rect=value;inlineVisible=visible;if(dialog!=null)return
        val root=host?:return;val web=findWeb(decor)?:return
        val scale=web.width/value.optDouble("viewportWidth",1.0);if(!scale.isFinite()||scale<=0)return
        val webLocation=IntArray(2);val parentLocation=IntArray(2);web.getLocationOnScreen(webLocation);decor.getLocationOnScreen(parentLocation)
        val width=(value.optDouble("width")*scale).roundToInt();val height=(value.optDouble("height")*scale).roundToInt()
        // Scrolling changes translation, not layout: remeasuring TextureView on every
        // JS frame queues expensive surface work and visibly trails the finger.
        val params=root.layoutParams as? FrameLayout.LayoutParams
        if(params==null||params.width!=width.coerceAtLeast(1)||params.height!=height.coerceAtLeast(1)||params.leftMargin!=0||params.topMargin!=0){
            root.layoutParams=FrameLayout.LayoutParams(width.coerceAtLeast(1),height.coerceAtLeast(1))
        }
        root.translationX=((value.optDouble("left")*scale)+webLocation[0]-parentLocation[0]).toFloat()
        root.translationY=((value.optDouble("top")*scale)+webLocation[1]-parentLocation[1]).toFloat()
        val clipTop=((value.optDouble("clipTop")-value.optDouble("top"))*scale).roundToInt().coerceIn(0,height.coerceAtLeast(0));val clipBottom=((value.optDouble("clipBottom")-value.optDouble("top"))*scale).roundToInt().coerceIn(0,height.coerceAtLeast(0))
        root.clipBounds=Rect(0,clipTop,width.coerceAtLeast(0),clipBottom);root.invalidateOutline()
        root.visibility=if(visible&&!uiOccluded&&clipBottom>clipTop)View.VISIBLE else View.INVISIBLE
        if(!visible||uiOccluded)pause()
    }
    fun control(value:JSONObject){if(value.has("resourceId")&&value.optString("resourceId")!=args.optString("resourceId"))return;if(value.has("ownerId")&&value.optString("ownerId")!=args.optString("ownerId"))return;when(value.getString("action")){
        "occlusion"->{
            val obscured=value.optBoolean("obscured")
            if(obscured){
                if(!uiOccluded){
                    wasPlayingBeforeOcclusion=primary?.playWhenReady==true
                    fullscreenHiddenByOcclusion=dialog?.isShowing==true
                    if(fullscreenHiddenByOcclusion)dialog?.hide()
                }
                uiOccluded=true
                pause()
            }else{
                uiOccluded=false
                if(fullscreenHiddenByOcclusion){
                    fullscreenHiddenByOcclusion=false
                    val full=dialog
                    if(full!=null){
                        full.show()
                        full.window?.let{androidx.core.view.WindowCompat.setDecorFitsSystemWindows(it,false);it.setLayout(-1,-1);it.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)}
                        fullWrapper?.let{androidx.core.view.ViewCompat.requestApplyInsets(it)}
                    }else{
                        inlineVisible=true
                    }
                }
                layout(rect,inlineVisible)
                if(wasPlayingBeforeOcclusion){
                    wasPlayingBeforeOcclusion=false
                    primary?.play()
                    secondary?.play()
                }
            }
        }
        "layout"->layout(value.getJSONObject("rect"),value.optBoolean("visible",true))
        "captions"->{captionsEnabled=!captionsEnabled;activity.getSharedPreferences("playback",0).edit().putBoolean("captions-enabled",captionsEnabled).apply();updateCaptions()}
        "subtitles"->{args.put("subtitles",value.optJSONArray("subtitles")?:org.json.JSONArray());updateCaptions()}
        "documentPrimary"->{require(primary!=null){"请先播放本堂课"};if(dialog==null)toggleFullscreen();studyLayout?.swap()}
        "slides"->{val slides=value.optJSONArray("slides")?:org.json.JSONArray();args.put("slides",slides);if(slidePage!=null)slidePage?.update(slides)else if(dialog!=null&&slides.length()>0){val wrapper=fullWrapper;val root=host;if(wrapper!=null&&root!=null)installStudy(dialog!!,wrapper,root)}}
        "seek"->{require(primary!=null){"请先播放本堂课"};require(!value.has("resourceId")||value.optString("resourceId")==args.optString("resourceId"));val pos=value.optLong("positionMs").coerceAtLeast(0);primary?.seekTo(pos);secondary?.seekTo(pos)}
        "fullscreen"->{require(primary!=null){"请先播放本堂课"};toggleFullscreen()}
        "playPause"->{primary?.let{if(it.playWhenReady)pause() else if(!uiOccluded)it.play()}}
        "speed"->{val speed=value.optDouble("speed",1.0).coerceIn(.5,3.0).toFloat();primary?.setPlaybackSpeed(speed);secondary?.setPlaybackSpeed(speed)}
        "camera"->{if(args.getJSONArray("tracks").length()>1){
            val tracks=args.getJSONArray("tracks").length()
            val position=primary?.currentPosition?:0L
            val speed=primary?.playbackParameters?.speed?:1f
            val wasPlaying=primary?.playWhenReady==true
            index=(index+1)%tracks
            primary?.let{setPlayerTrack(it,index,position);it.setPlaybackSpeed(speed);it.playWhenReady=wasPlaying&&!uiOccluded}
            if(secondary!=null||dualClosing){
                val otherIndex=(index+1)%tracks
                stopSecondary()
                secondary=makePlayer(otherIndex).apply{volume=0f;seekTo(position);playWhenReady=wasPlaying&&!uiOccluded}
                secondaryView?.apply{player=secondary;alpha=0f;visibility=View.VISIBLE}
                attachDualFade()
            }
            showCameraOverlay()
        }}
        "dual"->{if(secondary!=null||dualClosing)stopSecondary() else if(args.getJSONArray("tracks").length()>1){
            dualClosing=false
            dualFadeTimeout?.let{handler.removeCallbacks(it)}
            secondaryView?.animate()?.cancel()
            val otherIndex=if(index==0)1 else 0
            secondary=makePlayer(otherIndex).apply{volume=0f;seekTo(primary?.currentPosition?:0);playWhenReady=primary?.playWhenReady==true&&!uiOccluded}
            secondaryView?.apply{player=secondary;alpha=0f;visibility=View.VISIBLE}
            attachDualFade()
        }}
        "play"->if(!uiOccluded)primary?.play()
        "pause"->pause()
        "close"->if(!value.has("resourceId")||value.optString("resourceId")==args.optString("resourceId"))close()
    };updateControls()}
    private fun updateControls(){fullControls?.update(primary?.isPlaying?:false,primary?.playbackParameters?.speed?:1f,secondary!=null,args.optJSONArray("tracks")?.length()?.let{it>1}?:false)}
    private fun updateCaptions(){
        val position=primary?.currentPosition?:0;val lines=args.optJSONArray("subtitles");var text=""
        if(captionsEnabled&&lines!=null){for(i in 0 until lines.length()){val line=lines.optJSONObject(i)?:continue;if(line.optLong("bg")<=position&&line.optLong("ed")>position){text=line.optString("res").take(1500);break}}}
        captionView?.text=text;captionView?.visibility=if(text.isBlank())View.GONE else View.VISIBLE
        fullControls?.captions(captionsEnabled,(lines?.length()?:0)>0)
    }
    private fun updateProgress(){
        val duration=(primary?.duration?:0).coerceAtLeast(0);val position=primary?.currentPosition?:0
        if(!seeking)fullSeek?.progress=if(duration>0)(position*10000/duration).toInt().coerceIn(0,10000)else 0
        fullSeek?.isEnabled=duration>0;fun time(ms:Long):String{val seconds=ms/1000;return "${seconds/60}:${(seconds%60).toString().padStart(2,'0')}"}
        fullTime?.text="${time(position)} / ${time(duration)}"
    }
    private fun question(frame:JSONObject,full:Dialog){pause();full.dismiss();val document=frame.has("id");if(!document)frame.put("ownerId",args.optString("ownerId"));val name=if(document) "canvas-document-question" else "canvas-player-question";findWeb(decor)?.evaluateJavascript("window.dispatchEvent(new CustomEvent('"+name+"',{detail:"+frame.toString()+"}))",null)}
    private fun installStudy(full:Dialog,wrapper:LinearLayout,root:View,onChrome:(Boolean)->Unit=::showControls):FullscreenStudyLayout{
        studyLayout?.let{chromeRow?.removeView(it.menu);wrapper.removeView(it);it.release()}
        var page:EmbeddedDocument.LecturePage?=null
        val resourceId=args.optString("resourceId")
        val slides=FullscreenSlides(activity,args.optJSONArray("slides")?:org.json.JSONArray(),slideSelection)
        if(slides.available){
            slidePage=slides;slides.updatePosition(primary?.currentPosition?:0)
            page=EmbeddedDocument.LecturePage(slides,"课堂课件",{done->
                val frame=runCatching{slides.questionFrame(resourceId,primary?.currentPosition?:0)}
                done(frame.getOrNull(),frame.exceptionOrNull()?.message)
            },{slideSelection=slides.selection;slides.dispose();slidePage=null})
        }else{slides.dispose();page=activity.embeddedDocument.borrowForLecture(resourceId,full.window!!)}
        val document=page
        val stage=FullscreenStudyLayout(activity,root,page,{document?.capture?.invoke{frame,error->if(frame!=null)question(frame,full)else android.widget.Toast.makeText(activity,error,android.widget.Toast.LENGTH_SHORT).show()}},onChrome)
        studyLayout=stage;chromeRow?.addView(stage.menu);wrapper.addView(stage,0,LinearLayout.LayoutParams(-1,0,1f));return stage
    }
    private fun toggleFullscreen(){
        if(uiOccluded)return
        if(dialog!=null){dialog?.dismiss();return};val root=host?:return
        oldOrientation=activity.requestedOrientation
        (root.parent as? ViewGroup)?.removeView(root);root.clipBounds=null;root.visibility=View.VISIBLE
        root.translationX=0f;root.translationY=0f
        primaryView?.hideController();primaryView?.useController=false
        val full=Dialog(activity,android.R.style.Theme_Black_NoTitleBar_Fullscreen);full.requestWindowFeature(Window.FEATURE_NO_TITLE);dialog=full
        val wrapper=LinearLayout(activity).apply{orientation=LinearLayout.VERTICAL;setBackgroundColor(Color.BLACK)}
        fullWrapper=wrapper;installStudy(full,wrapper,root)
        val progress=LinearLayout(activity).apply{gravity=Gravity.CENTER_VERTICAL;setPadding(16,0,16,0)}
        fullTime=TextView(activity).apply{textSize=12f;setTextColor(Color.LTGRAY);setPadding(8,0,16,0)};progress.addView(fullTime)
        fullSeek=android.widget.SeekBar(activity).apply{max=10000;progressTintList=android.content.res.ColorStateList.valueOf(Color.WHITE);thumbTintList=android.content.res.ColorStateList.valueOf(Color.WHITE);contentDescription="播放进度";setOnSeekBarChangeListener(object:android.widget.SeekBar.OnSeekBarChangeListener{override fun onProgressChanged(bar:android.widget.SeekBar,value:Int,user:Boolean){};override fun onStartTrackingTouch(bar:android.widget.SeekBar){seeking=true};override fun onStopTrackingTouch(bar:android.widget.SeekBar){val duration=primary?.duration?:0;if(duration>0)control(JSONObject().put("action","seek").put("positionMs",duration*bar.progress/10000));seeking=false;updateProgress()}})}
        progress.addView(fullSeek,LinearLayout.LayoutParams(0,(32*activity.resources.displayMetrics.density).roundToInt(),1f))
        val toolbar=FullscreenControls(activity){action->try{when(action){
            "exit"->full.dismiss()
            "document"->studyLayout?.toggleSmall()
            "swap"->studyLayout?.swap()
            "speed"->{val speeds=listOf(.75f,1f,1.25f,1.5f,2f);val at=speeds.indexOf(primary?.playbackParameters?.speed?:1f);control(JSONObject().put("action","speed").put("speed",speeds[(at+1)%speeds.size]))}
            "capture"->question(capture(),full)
            else->control(JSONObject().put("action",action))
        }}catch(_:Exception){android.widget.Toast.makeText(activity,"操作未完成，请待画面稳定后重试",android.widget.Toast.LENGTH_SHORT).show()}}
        fullControls=toolbar
        val row=LinearLayout(activity).apply{
            orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER
            addView(toolbar);studyLayout?.let{addView(it.menu)}
        }
        chromeRow=row
        val strip=android.widget.HorizontalScrollView(activity).apply{
            isHorizontalScrollBarEnabled=false;isFillViewport=true;addView(row)
        }
        val chrome=LinearLayout(activity).apply{
            orientation=LinearLayout.VERTICAL;addView(progress);addView(strip)
            setPadding(8,0,8,(6*resources.displayMetrics.density).roundToInt())
        }
        chromePanel=chrome;wrapper.addView(chrome);full.setContentView(wrapper)
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(wrapper){view,insets->val bars=insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.displayCutout());view.setPadding(bars.left,bars.top,bars.right,bars.bottom);androidx.core.view.WindowInsetsCompat.CONSUMED}
        full.setOnDismissListener{
            if(uiOccluded&&fullscreenHiddenByOcclusion)return@setOnDismissListener
            if(dialog===full){
                releaseFullscreen();primaryView?.useController=false;primaryView?.hideController()
                (root.parent as? ViewGroup)?.removeView(root)
                decor.addView(root)
                root.alpha=0.35f
                val restoreLayout=Runnable{
                    if(host!==root||dialog!=null)return@Runnable
                    root.alpha=0.35f
                    layout(rect,inlineVisible)
                    findWeb(decor)?.evaluateJavascript("window.dispatchEvent(new Event('canvas-floating-layout'));window.__yansiPlayerLayoutSync&&window.__yansiPlayerLayoutSync()",null)
                    root.animate().cancel()
                    root.animate().alpha(1f).setDuration(180L).start()
                }
                root.postDelayed(restoreLayout,120L)
                activity.embeddedDocument.raiseVisible()
            }
        }
        full.window?.attributes?.windowAnimations=R.style.NativeFullscreenWindowAnimation
        full.show();full.window?.let{it.attributes=it.attributes.apply{windowAnimations=R.style.NativeFullscreenWindowAnimation};androidx.core.view.WindowCompat.setDecorFitsSystemWindows(it,false);it.setLayout(-1,-1);it.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)};androidx.core.view.ViewCompat.requestApplyInsets(wrapper);root.invalidateOutline();updateControls();updateProgress();updateCaptions();activity.requestedOrientation=ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
    private fun positionKey()="${accountHash(account)}:${args.optString("resourceId")}"
    fun snapshot()=JSONObject().put("opened",primary!=null).put("positionMs",primary?.currentPosition?:0).put("durationMs",(primary?.duration?:0).coerceAtLeast(0)).put("playing",primary?.isPlaying?:false).put("playWhenReady",primary?.playWhenReady?:false).put("fullscreen",dialog!=null).put("dual",secondary!=null).put("resourceId",args.optString("resourceId")).put("ownerId",args.optString("ownerId")).put("speed",primary?.playbackParameters?.speed?:1f).put("camera",index).put("state",primary?.playbackState?:Player.STATE_IDLE)
    fun capture():JSONObject {
        require(primary!=null){"请先播放本堂课"}
        require(primary?.playbackState==Player.STATE_READY||primary?.playbackState==Player.STATE_ENDED){"视频正在缓冲，请稍后截图"}
        val texture=primaryView?.videoSurfaceView as? android.view.TextureView ?: error("当前播放器无法截图")
        require(texture.isAvailable){"视频画面尚未就绪"}
        val source=texture.bitmap ?: error("尚未获取到视频画面")
        val scale=(1280f/maxOf(source.width,source.height)).coerceAtMost(1f)
        val image=if(scale<1f)android.graphics.Bitmap.createScaledBitmap(source,(source.width*scale).roundToInt().coerceAtLeast(1),(source.height*scale).roundToInt().coerceAtLeast(1),true)else source
        val output=java.io.ByteArrayOutputStream();image.compress(android.graphics.Bitmap.CompressFormat.JPEG,88,output)
        if(image!==source)image.recycle();source.recycle()
        return JSONObject().put("image","data:image/jpeg;base64,"+android.util.Base64.encodeToString(output.toByteArray(),android.util.Base64.NO_WRAP)).put("positionMs",primary?.currentPosition?:0).put("resourceId",args.optString("resourceId")).put("ownerId",args.optString("ownerId"))
    }
    private fun savePlayback(){primary?.let{activity.getSharedPreferences("playback",0).edit().putLong(positionKey(),it.currentPosition).putFloat(positionKey()+":speed",if(holdMessage?.visibility==View.VISIBLE)heldSpeed else it.playbackParameters.speed).putInt(positionKey()+":camera",index).putBoolean(positionKey()+":dual",secondary!=null).apply();lastSavedAt=android.os.SystemClock.elapsedRealtime()}}
    fun pause(){holdSpeed?.cancel();savePlayback();primary?.pause();secondary?.pause()}
    private fun attachDualFade(){
        val player=secondary?:return
        val view=secondaryView?:return
        dualFadeTimeout?.let{handler.removeCallbacks(it)}
        lateinit var listener:Player.Listener
        val showView={
            view.animate().cancel()
            if(secondary===player&&!dualClosing)view.animate().alpha(1f).setDuration(180L).start()
        }
        listener=object:Player.Listener{
            override fun onRenderedFirstFrame(){player.removeListener(listener);dualFadeTimeout?.let{handler.removeCallbacks(it)};dualFadeTimeout=null;showView()}
        }
        player.addListener(listener)
        val timeout=Runnable{player.removeListener(listener);dualFadeTimeout=null;showView()}
        dualFadeTimeout=timeout;handler.postDelayed(timeout,2000L)
    }
    private fun stopSecondary(){
        if(dualClosing)return
        dualClosing=true
        dualFadeTimeout?.let{handler.removeCallbacks(it)};dualFadeTimeout=null
        val target=secondary;val view=secondaryView
        val finishRemoval={
            if(view!=null)view.player=null
            if(secondary===target)secondary=null
            target?.release()
            if(view!=null){view.alpha=1f;view.visibility=View.GONE}
            dualClosing=false
        }
        if(view!=null&&view.visibility==View.VISIBLE&&view.alpha>0f){
            view.animate().cancel()
            view.animate().alpha(0f).setDuration(150L).withEndAction{finishRemoval()}.start()
        }else finishRemoval()
    }
    private fun releaseFullscreen(){studyLayout?.release();studyLayout=null;chromePanel=null;chromeRow=null;fullWrapper=null;fullControls=null;fullSeek=null;fullTime=null;seeking=false;dialog=null;activity.requestedOrientation=oldOrientation}
    fun onHostPause(){
        pausedByLifecycle=primary?.playWhenReady==true
        holdSpeed?.cancel()
        savePlayback()
        primary?.pause()
        secondary?.pause()
    }
    fun onHostResume(){
        val shouldResume=pausedByLifecycle&&!uiOccluded
        pausedByLifecycle=false
        if(shouldResume)primary?.play()
    }
    fun close(){
        handler.removeCallbacks(sync);clearCameraOverlay();pausedByLifecycle=false;wasPlayingBeforeOcclusion=false;fullscreenHiddenByOcclusion=false
        pause();dualFadeTimeout?.let{handler.removeCallbacks(it)};dualFadeTimeout=null
        secondaryView?.animate()?.cancel()
        stopSecondary()
        if(dualClosing){
            dualClosing=false
            val view=secondaryView;view?.player=null
            secondary?.release();secondary=null
            if(view!=null){view.alpha=1f;view.visibility=View.GONE}
        }
        holdSpeed=null;holdMessage=null;captionView=null
        dialog?.let{fullscreenHiddenByOcclusion=false;it.dismiss();releaseFullscreen()}
        slideSelection=null;primaryView?.player=null;primary?.release();primary=null
        host?.let{(it.parent as? ViewGroup)?.removeView(it)};host=null
    }
}
