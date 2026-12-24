package com.canvas.sjtu.mobile

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/** Explicit parallel / picture-in-picture / single modes, sharing the existing surfaces. */
class FullscreenStudyLayout(context:Context,private val video:View,private val page:EmbeddedDocument.LecturePage?,private val question:()->Unit,private val onChrome:(Boolean)->Unit={}):FrameLayout(context){
    private fun dp(n:Int)=(n*resources.displayMetrics.density).roundToInt()
    private val preferences=context.getSharedPreferences("lecture-layout-v3",0)
    private var chromeVisible=true
    private var locked=false
    private val area=FrameLayout(context)
    internal val menu=LinearLayout(context).apply{gravity=Gravity.CENTER_VERTICAL;background=GradientDrawable().apply{setColor(0xdd11141a.toInt());cornerRadius=dp(16).toFloat();setStroke(dp(1),0x33ffffff)};setPadding(dp(4),0,dp(4),0);elevation=dp(6).toFloat()}
    private val videoCard=FrameLayout(context)
    private val documentCard=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;setBackgroundColor(Color.WHITE)}
    private val documentBar=LinearLayout(context).apply{gravity=Gravity.CENTER_VERTICAL;setBackgroundColor(Color.rgb(239,242,248))}
    private val videoBar=TextView(context).apply{text="⠿";contentDescription="移动录播小窗";textSize=18f;setTextColor(Color.WHITE);setPadding(dp(8),0,dp(8),0);gravity=Gravity.CENTER_VERTICAL;setBackgroundColor(0xcc18202e.toInt())}
    private val divider=FrameLayout(context).apply{contentDescription="左右拖动调整录播与课件比例";addView(View(context).apply{background=GradientDrawable().apply{setColor(Color.rgb(127,140,165));cornerRadius=dp(2).toFloat()}},LayoutParams(dp(4),dp(56),Gravity.CENTER))}
    private val resize=object:View(context){private val paint=Paint(Paint.ANTI_ALIAS_FLAG).apply{color=Color.WHITE;strokeWidth=dp(2).toFloat();strokeCap=Paint.Cap.ROUND};override fun onDraw(canvas:Canvas){val w=width.toFloat();val h=height.toFloat();canvas.drawLine(w-dp(16),h-dp(5),w-dp(5),h-dp(16),paint);canvas.drawLine(w-dp(10),h-dp(5),w-dp(5),h-dp(10),paint)}}.apply{contentDescription="拖动右下角调整小窗大小";background=GradientDrawable().apply{setColor(0xe6354260.toInt());cornerRadius=dp(12).toFloat()};isFocusable=true}
    private val edgeHandle=Glyph(context,"grip").apply{contentDescription="显示播放控件";isClickable=true;isFocusable=true;background=RippleDrawable(ColorStateList.valueOf(0x33ffffff),GradientDrawable().apply{setColor(0xb8181b21.toInt());setCornerRadii(floatArrayOf(dp(13).toFloat(),dp(13).toFloat(),0f,0f,0f,0f,dp(13).toFloat(),dp(13).toFloat()))},null);setOnClickListener{setChrome(true)};visibility=View.GONE}
    private val lockShield=View(context).apply{isClickable=true;isFocusable=false;contentDescription="已锁定播放控件";setOnClickListener{showUnlock()};visibility=View.GONE}
    private val unlockButton=Glyph(context,"lock").apply{unlocked=true;contentDescription="解锁播放控件";isClickable=true;isFocusable=true;background=RippleDrawable(ColorStateList.valueOf(0x44ffffff),GradientDrawable().apply{setColor(0xd9181b21.toInt());cornerRadius=dp(14).toFloat();setStroke(dp(1),0x55ffffff)},null);setOnClickListener{setLocked(false)};visibility=View.GONE}
    private val modes=linkedMapOf<String,TextView>()
    private var mode=preferences.getString("mode","parallel").takeIf{it in listOf("parallel","pip","single")}?:"parallel"
    private var swapped=false;private var ratio=PreviewGeometry.ratio(preferences.getFloat("ratio",.55f))
    private var box=floatArrayOf(preferences.getFloat("x",.64f),preferences.getFloat("y",.04f),preferences.getFloat("w",.34f),preferences.getFloat("h",.44f))
    private var borrowedViewport:StudyPreviewViewport?=null
    private val hideUnlock=Runnable{unlockButton.visibility=View.GONE}
    init{
        layoutTransition=android.animation.LayoutTransition()
        setBackgroundColor(Color.BLACK);addView(area,LayoutParams(-1,-1))
        videoCard.addView(video,LayoutParams(-1,-1));videoCard.addView(videoBar,LayoutParams(-1,dp(36),Gravity.TOP));area.addView(videoCard)
        if(page!=null){
            val questionLabel=if(page.view is FullscreenSlides) "当前课件切片问 AI" else "课件截图提问"
            menu.addView(iconAction("swap","互换课件与录播"){swap()},iconParams());menu.addView(iconAction("camera",questionLabel){question()},iconParams())
            for((id,label) in listOf("parallel" to "并排","pip" to "小窗","single" to "单页")){val button=action(label){mode=id;save();place()};modes[id]=button;menu.addView(button,LinearLayout.LayoutParams(dp(48),dp(26)).apply{marginEnd=dp(3)})}
            val title=TextView(context).apply{text="⠿";contentDescription="移动课件小窗";textSize=18f;setTextColor(Color.rgb(75,85,105));gravity=Gravity.CENTER}
            documentBar.addView(title,LinearLayout.LayoutParams(0,dp(28),1f));documentBar.addView(action("−"){scaleBox(.85f)},LinearLayout.LayoutParams(dp(28),dp(28)));documentBar.addView(action("+"){scaleBox(1.15f)},LinearLayout.LayoutParams(dp(28),dp(28)));documentBar.addView(action("⇄"){swap()}.apply{contentDescription="互换课件与录播"},LinearLayout.LayoutParams(dp(28),dp(28)));documentBar.addView(action("✧",question).apply{contentDescription="课件截图提问"},LinearLayout.LayoutParams(dp(28),dp(28)));documentCard.addView(documentBar)
            if(page.view is FullscreenSlides){documentCard.addView(page.view,LinearLayout.LayoutParams(-1,0,1f));page.view.floatingActions({swap()},question);gesture(page.view.floatingHandle,false)}
            else{val preview=StudyPreviewViewport(context,page.view);borrowedViewport=preview;documentCard.addView(preview,LinearLayout.LayoutParams(-1,0,1f))}
            area.addView(documentCard);area.addView(divider);area.addView(resize,LayoutParams(dp(22),dp(22)))
            for(card in listOf(videoCard,documentCard)){card.clipToOutline=true;card.background=GradientDrawable().apply{setColor(if(card===documentCard)Color.WHITE else Color.BLACK);cornerRadius=dp(12).toFloat()}}
            gesture(documentBar,false);gesture(videoBar,false);gesture(resize,true)
            divider.setOnTouchListener{_,event->if(event.actionMasked==MotionEvent.ACTION_MOVE||event.actionMasked==MotionEvent.ACTION_DOWN){val location=IntArray(2);area.getLocationOnScreen(location);ratio=PreviewGeometry.ratio((event.rawX-location[0])/area.width.coerceAtLeast(1));place();parent?.requestDisallowInterceptTouchEvent(true)}else if(event.actionMasked==MotionEvent.ACTION_UP||event.actionMasked==MotionEvent.ACTION_CANCEL){save();parent?.requestDisallowInterceptTouchEvent(false)};true}
        }else{videoBar.visibility=View.GONE}
        menu.addView(iconAction("lock","锁定播放控件"){setLocked(true)},iconParams());menu.addView(iconAction("chevron","收起播放控件"){setChrome(false)},iconParams())

        addView(edgeHandle,LayoutParams(dp(18),dp(40),Gravity.END or Gravity.CENTER_VERTICAL))
        addView(lockShield,LayoutParams(-1,-1))
        addView(unlockButton,LayoutParams(dp(28),dp(28),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=dp(6)})
    }
    private fun iconParams()=LinearLayout.LayoutParams(dp(30),dp(30)).apply{marginEnd=dp(2)}
    private fun iconAction(kind:String,description:String,run:()->Unit)=Glyph(context,kind).apply{contentDescription=description;isClickable=true;isFocusable=true;background=RippleDrawable(ColorStateList.valueOf(0x33ffffff),GradientDrawable().apply{setColor(Color.TRANSPARENT);cornerRadius=dp(15).toFloat()},null);setOnClickListener{run()}}
    private fun action(label:String,run:()->Unit)=TextView(context).apply{text=label;textSize=12f;gravity=Gravity.CENTER;setTextColor(Color.rgb(196,209,236));isClickable=true;isFocusable=true;contentDescription=label;background=GradientDrawable().apply{setColor(Color.TRANSPARENT);cornerRadius=dp(10).toFloat()};setOnClickListener{run()}}
    fun setChrome(visible:Boolean){if(locked){showUnlock();return};applyChrome(visible)}
    private fun applyChrome(visible:Boolean){
        chromeVisible=visible
        val showHandle=!visible&&!locked
        edgeHandle.animate().cancel()
        if(showHandle){
            edgeHandle.visibility=View.VISIBLE
            edgeHandle.isClickable=true
            edgeHandle.importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_YES
            edgeHandle.bringToFront()
            edgeHandle.animate().alpha(1f).setDuration(160L).start()
        }else{
            edgeHandle.isClickable=false
            edgeHandle.importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
            edgeHandle.animate().alpha(0f).setDuration(140L).withEndAction{
                if(!chromeVisible)edgeHandle.visibility=View.GONE
            }.start()
        }
        onChrome(visible)
    }
    fun toggleChrome(){setChrome(!chromeVisible)}
    /** A tap on the video toggles chrome; while locked it only reveals the unlock affordance. */
    fun onVideoTap(){if(locked)showUnlock()else toggleChrome()}
    private fun showUnlock(){if(!locked)return;unlockButton.visibility=View.VISIBLE;unlockButton.bringToFront();removeCallbacks(hideUnlock);postDelayed(hideUnlock,3000)}
    fun setLocked(value:Boolean){
        if(locked==value)return
        locked=value;removeCallbacks(hideUnlock);unlockButton.visibility=View.GONE;lockShield.visibility=if(value)View.VISIBLE else View.GONE
        if(value){applyChrome(false);android.widget.Toast.makeText(context,"已锁定，点按画面可显示解锁按钮",android.widget.Toast.LENGTH_SHORT).show()}else applyChrome(true)
    }
    fun swap(){if(page==null)return;swapped=!swapped;place()}
    fun toggleSmall(){if(page==null){android.widget.Toast.makeText(context,"本堂课暂无平台课件切片",android.widget.Toast.LENGTH_SHORT).show();return};mode=when(mode){"parallel"->"pip";"pip"->"single";else->"parallel"};save();place()}
    private fun save(){preferences.edit().putString("mode",mode).putFloat("ratio",ratio).putFloat("x",box[0]).putFloat("y",box[1]).putFloat("w",box[2]).putFloat("h",box[3]).apply()}
    private fun scaleBox(factor:Float){box[2]*=factor;box[3]*=factor;place();save()}
    private fun gesture(handle:View,sizing:Boolean){
        var startX=0f;var startY=0f;var origin=box.copyOf()
        handle.setOnTouchListener{_,event->when(event.actionMasked){
            MotionEvent.ACTION_DOWN->{if(mode!="pip")return@setOnTouchListener false;startX=event.rawX;startY=event.rawY;origin=box.copyOf();parent?.requestDisallowInterceptTouchEvent(true);true}
            MotionEvent.ACTION_MOVE->{val dx=(event.rawX-startX)/area.width.coerceAtLeast(1);val dy=(event.rawY-startY)/area.height.coerceAtLeast(1);box=if(sizing)floatArrayOf(origin[0],origin[1],origin[2]+dx,origin[3]+dy)else floatArrayOf(origin[0]+dx,origin[1]+dy,origin[2],origin[3]);place();true}
            MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL->{save();parent?.requestDisallowInterceptTouchEvent(false);true}
            else->false
        }}
    }
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){super.onSizeChanged(w,h,oldw,oldh);post{if(!preferences.contains("w")&&area.height>0){box[3]=(area.width*box[2]*9f/16f+dp(30))/area.height};place()}}
    private fun place(){
        val w=area.width;val h=area.height;if(w<1||h<1)return
        if(page==null){videoCard.layoutParams=LayoutParams(-1,-1);return}
        modes.forEach{(id,button)->button.isSelected=id==mode;button.setTextColor(if(id==mode)Color.WHITE else Color.rgb(145,155,176));button.background=if(id==mode)GradientDrawable().apply{setColor(Color.rgb(48,57,77));cornerRadius=dp(10).toFloat()}else null}
        val main=if(swapped)documentCard else videoCard;val other=if(swapped)videoCard else documentCard
        videoCard.visibility=View.VISIBLE;documentCard.visibility=View.VISIBLE;videoCard.elevation=0f;documentCard.elevation=0f;videoBar.visibility=View.GONE;documentBar.visibility=View.GONE;divider.visibility=View.GONE;resize.visibility=View.GONE
        video.layoutParams=LayoutParams(-1,-1)
        (page.view as? FullscreenSlides)?.setCompact(mode=="pip"&&!swapped)
        when(mode){
            "parallel"->{val first=(w*ratio).roundToInt();val gap=dp(20);main.layoutParams=LayoutParams((first-gap/2).coerceAtLeast(1),-1);other.layoutParams=LayoutParams((w-first-gap/2).coerceAtLeast(1),-1).apply{leftMargin=first+gap/2};divider.visibility=View.VISIBLE;divider.layoutParams=LayoutParams(gap,-1).apply{leftMargin=first-gap/2};divider.bringToFront()}
            "single"->{main.layoutParams=LayoutParams(-1,-1);other.visibility=View.GONE}
            else->{box=PreviewGeometry.box(box[0],box[1],box[2],box[3],w.toFloat(),h.toFloat(),resources.displayMetrics.density);main.layoutParams=LayoutParams(-1,-1);other.layoutParams=LayoutParams((box[2]*w).roundToInt(),(box[3]*h).roundToInt()).apply{leftMargin=(box[0]*w).roundToInt();topMargin=(box[1]*h).roundToInt()};other.elevation=dp(8).toFloat();other.bringToFront();if(swapped){videoBar.visibility=View.VISIBLE;videoBar.layoutParams=LayoutParams(dp(32),dp(26),Gravity.TOP or Gravity.START)}else if(page.view !is FullscreenSlides)documentBar.visibility=View.VISIBLE;resize.visibility=View.VISIBLE;resize.layoutParams=LayoutParams(dp(22),dp(22)).apply{leftMargin=((box[0]+box[2])*w).roundToInt()-dp(22);topMargin=((box[1]+box[3])*h).roundToInt()-dp(22)-(if(!swapped&&page.view is FullscreenSlides)dp(30)else 0)};resize.elevation=dp(10).toFloat();resize.bringToFront()}
        }
        if(locked)lockShield.bringToFront();if(unlockButton.visibility==View.VISIBLE)unlockButton.bringToFront()
    }
    fun release(){borrowedViewport?.detachContent();page?.release?.invoke();(video.parent as? ViewGroup)?.removeView(video)}
    /** Small, text-free vector glyphs keep the edge handle and lock affordance compact. */
    private inner class Glyph(context:Context,private val kind:String):View(context){
        var unlocked=false
        private val stroke=Paint(Paint.ANTI_ALIAS_FLAG).apply{color=Color.rgb(232,237,247);style=Paint.Style.STROKE;strokeWidth=1.9f;strokeCap=Paint.Cap.ROUND;strokeJoin=Paint.Join.ROUND}
        override fun onDraw(canvas:Canvas){
            val side=minOf(width,height).toFloat();if(side<=0f)return
            canvas.save();canvas.translate((width-side)/2f,(height-side)/2f);canvas.scale(side/24f,side/24f)
            when(kind){
                "lock"->{canvas.drawRoundRect(RectF(7f,11f,17f,20f),2.2f,2.2f,stroke);if(unlocked)canvas.drawArc(RectF(10.5f,5f,19f,14f),205f,120f,false,stroke)else canvas.drawArc(RectF(9f,5f,15f,13f),180f,180f,false,stroke)}
                "grip"->{canvas.drawLine(15f,7f,9f,7f,stroke);canvas.drawLine(15f,12f,9f,12f,stroke);canvas.drawLine(15f,17f,9f,17f,stroke)}
                "swap"->{canvas.drawLine(4f,9f,20f,9f,stroke);canvas.drawLine(16f,5f,20f,9f,stroke);canvas.drawLine(16f,13f,20f,9f,stroke);canvas.drawLine(20f,15f,4f,15f,stroke);canvas.drawLine(8f,11f,4f,15f,stroke);canvas.drawLine(8f,19f,4f,15f,stroke)}
                "camera"->{canvas.drawRoundRect(RectF(3f,8f,21f,20f),2.5f,2.5f,stroke);canvas.drawLine(8f,8f,10f,5f,stroke);canvas.drawLine(10f,5f,14f,5f,stroke);canvas.drawLine(14f,5f,16f,8f,stroke);canvas.drawCircle(12f,14f,3.2f,stroke)}
                "chevron"->{canvas.drawLine(6f,15f,12f,9f,stroke);canvas.drawLine(12f,9f,18f,15f,stroke)}
            }
            canvas.restore()
        }
    }
}
