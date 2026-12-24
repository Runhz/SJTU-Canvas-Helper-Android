package com.canvas.sjtu.mobile

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.MotionEvent
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Future

/** Display the platform's timed slide images directly, reusing one bounded image surface. */
class FullscreenSlides(private val activity:MainActivity,slides:JSONArray,saved:Selection?=null):LinearLayout(activity){
    data class Selection(val following:Boolean,val index:Int,val scale:Float)
    private data class Slide(val image:String?,val time:Long?)
    private var rows=parse(slides)
    private fun parse(slides:JSONArray)=(0 until slides.length()).mapNotNull{index->val row=slides.optJSONObject(index)?:return@mapNotNull null;val url=row.optString("image").takeIf(SlidePolicy::allowed);Slide(url,row.optLong("timeMs",-1).takeIf{it>=0})}
    private var index=-1;private var following=saved?.following?:true;private var lastPosition=0L;private var ticket=0;private var disposed=false
    private var pending:Future<*>?=null;private var bitmap:Bitmap?=null;private var attachment:String?=null
    private fun dp(n:Int)=(n*resources.displayMetrics.density).toInt()
    val floatingHandle=TextView(activity).apply{text="⠿";textSize=18f;gravity=Gravity.CENTER;setTextColor(Color.rgb(110,120,135));contentDescription="移动课件小窗"}
    private val bar=LinearLayout(activity).apply{gravity=Gravity.CENTER_VERTICAL;setBackgroundColor(Color.rgb(249,250,252));setPadding(dp(3),dp(2),dp(3),dp(2))}
    private val image=ImageView(activity).apply{scaleType=ImageView.ScaleType.FIT_CENTER;setBackgroundColor(Color.WHITE);contentDescription="当前课件切片"}
    private val status=TextView(activity).apply{textSize=13f;gravity=Gravity.CENTER;setTextColor(Color.rgb(85,93,108));setBackgroundColor(Color.WHITE);setPadding(24,12,24,12);setOnClickListener{show(index,true)}}
    private val viewport=StudyPreviewViewport(activity,image)
    private val preview=FrameLayout(activity).apply{addView(viewport,FrameLayout.LayoutParams(-1,-1));addView(status,FrameLayout.LayoutParams(-1,-1))}
    private val zoomControls=viewport.controls(true)
    private val caption=TextView(activity).apply{textSize=10f;gravity=Gravity.CENTER;setTextColor(Color.rgb(53,89,194));isClickable=true;isFocusable=true;setOnClickListener{following=!following;if(following)updatePosition(lastPosition);updateCaption()}}
    private val previous=button("↑","上一张课件"){page(-1)}
    private val next:TextView
    val available get()=rows.isNotEmpty()
    val selection get()=Selection(following,index,viewport.scale)
    init{
        orientation=VERTICAL;setBackgroundColor(Color.WHITE);addView(preview,LayoutParams(-1,0,1f));addView(zoomControls,LayoutParams(-1,dp(28)))
        viewport.setScale(saved?.scale?:1f)
        bar.addView(floatingHandle,0,LayoutParams(dp(20),dp(26)))
        bar.addView(caption,LayoutParams(0,dp(26),1f));next=button("↓","下一张课件"){page(1)};addView(bar,LayoutParams(-1,dp(34)))
        var downX=0f;var downY=0f
        image.setOnTouchListener{_,event->when(event.actionMasked){
            MotionEvent.ACTION_DOWN->{downX=event.x;downY=event.y;true}
            MotionEvent.ACTION_UP->{val dy=event.y-downY;val dx=event.x-downX;if(kotlin.math.abs(dy)>dp(40)&&kotlin.math.abs(dy)>kotlin.math.abs(dx)*1.3f)page(if(dy<0)1 else -1);true}
            else->true
        }}
        if(!following&&available)show((saved?.index?:0).coerceIn(0,rows.lastIndex)) else updateCaption()
    }
    private fun button(text:String,label:String,run:()->Unit):TextView{
        val view=TextView(activity).apply{this.text=text;textSize=16f;gravity=Gravity.CENTER;setTextColor(Color.rgb(53,68,95));isClickable=true;isFocusable=true;contentDescription=label;background=GradientDrawable().apply{setColor(Color.WHITE);setStroke(dp(1),Color.rgb(226,231,238));cornerRadius=dp(7).toFloat()};setOnClickListener{run()}}
        bar.addView(view,LayoutParams(dp(24),dp(26)).apply{leftMargin=dp(1);rightMargin=dp(1)});return view
    }
    fun floatingActions(swap:()->Unit,question:()->Unit){button("⇄","互换课件与录播",swap);button("✧","当前课件切片问 AI",question)}
    fun setCompact(value:Boolean){floatingHandle.visibility=if(value)View.VISIBLE else View.GONE;zoomControls.visibility=if(value)View.GONE else View.VISIBLE;bar.layoutParams=LayoutParams(-1,dp(if(value)30 else 34))}
    fun update(slides:JSONArray){
        val next=parse(slides);if(next==rows)return
        val previous=index;rows=next;index=-1
        if(!available){resetImage();showStatus("平台暂无可用课件切片");updateCaption()}
        else if(following)updatePosition(lastPosition)else show(previous.coerceIn(0,rows.lastIndex))
    }
    fun updatePosition(position:Long){lastPosition=position;if(following&&available)show(rows.indexOfLast{it.time!=null&&it.time<=position}.coerceAtLeast(0))}
    private fun page(delta:Int){val at=index+delta;if(at !in rows.indices)return;following=false;show(at)}
    private fun updateCaption(){
        val number="${index+1}/${rows.size}";caption.text=if(available)"$number ${if(following)"跟随" else "手动"}" else "暂无课件"
        caption.isEnabled=available;previous.isEnabled=index>0;next.isEnabled=index>=0&&index<rows.lastIndex
        caption.setTextColor(if(following)Color.rgb(53,89,194)else Color.rgb(110,116,128));caption.contentDescription="第 ${index+1} / ${rows.size} 张课件，"+(if(following) "跟随中，点此暂停跟随" else "点此恢复跟随播放")
    }
    private fun showStatus(label:String,retry:Boolean=false){status.text=label;status.isClickable=retry;status.isFocusable=retry;status.visibility=View.VISIBLE}
    private fun resetImage(){
        ticket++;pending?.cancel(true);SlideImages.executor.purge();image.setImageDrawable(null);bitmap?.recycle();bitmap=null;attachment=null
    }
    private fun show(at:Int,force:Boolean=false){
        if(disposed||(!force&&at==index)||at !in rows.indices)return
        resetImage();index=at;updateCaption();viewport.recenter()
        val url=rows[at].image
        if(url==null){showStatus("课件画面暂不可用");return}
        showStatus("正在加载课件…");val current=ticket
        pending=SlideImages.executor.submit{
            try{
                val result=SlideImages.load(url,1600)
                val encoded=try{SlideImages.jpegDataUrl(result)}catch(e:Exception){result.recycle();throw e}
                activity.runOnUiThread{if(disposed||ticket!=current)result.recycle()else{bitmap=result;attachment=encoded;image.setImageBitmap(result);image.contentDescription="第 ${at+1} 张课件切片";status.visibility=View.GONE}}
            }catch(_:Exception){activity.runOnUiThread{if(!disposed&&ticket==current)showStatus("课件画面暂不可用，点此重试",true)}}
        }
    }
    fun questionFrame(resourceId:String,playbackPosition:Long):JSONObject {
        require(isShown){"请先显示课件切片"}
        val shown=attachment?:error("请先加载当前课件图片，再提问")
        val cue=rows[index].time
        return JSONObject().put("image",shown).put("resourceId",resourceId).put("slideNumber",index+1)
            .put("slideTimeMs",cue?:JSONObject.NULL).put("positionMs",cue?:playbackPosition)
    }
    fun dispose(){disposed=true;resetImage()}
}
