package com.canvas.sjtu.mobile

import android.app.Activity
import android.os.Bundle
import android.graphics.*
import android.graphics.pdf.PdfRenderer
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.*
import android.widget.*
import java.util.concurrent.Executors

class LocalReader:Activity(){
    private val worker=Executors.newSingleThreadExecutor()
    private var doc:PdfRenderer?=null
    private lateinit var image:ImageView
    private lateinit var loading:TextView
    private lateinit var contentBox:FrameLayout
    private lateinit var count:TextView
    private lateinit var layout:LinearLayout
    private var page=0
    private var busy=false
    private fun px(n:Int)=(n*resources.displayMetrics.density).toInt()
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        page=savedInstanceState?.getInt("page")?:0
        val prefs=getSharedPreferences("appearance",MODE_PRIVATE)
        val dark=if(prefs.contains("dark"))prefs.getBoolean("dark",false)else(resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES
        val surfaceColor=if(dark)Color.parseColor("#1c1a18")else Color.parseColor("#f7f5f1")
        val inkColor=if(dark)Color.parseColor("#f2ece6")else Color.parseColor("#22201d")
        val mutedColor=if(dark)Color.parseColor("#a99f96")else Color.parseColor("#7d756d")
        window.statusBarColor=surfaceColor;window.navigationBarColor=surfaceColor
        androidx.core.view.WindowInsetsControllerCompat(window,window.decorView).apply{isAppearanceLightStatusBars=!dark;isAppearanceLightNavigationBars=!dark}
        layout=LinearLayout(this).apply{
            orientation=LinearLayout.VERTICAL
            setBackgroundColor(surfaceColor)
            setOnApplyWindowInsetsListener{v,insets->
                v.setPadding(insets.systemWindowInsetLeft,insets.systemWindowInsetTop,insets.systemWindowInsetRight,insets.systemWindowInsetBottom)
                insets
            }
        }
        val bar=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
        fun action(label:String,run:()->Unit){
            bar.addView(Button(this,null,android.R.attr.borderlessButtonStyle).apply{
                text=label;textSize=14f;setTextColor(Color.rgb(154,70,47));setOnClickListener{run()}
            })
        }
        action("返回"){finish()}
        count=TextView(this).apply{gravity=Gravity.CENTER;setTextColor(inkColor);text="本地预览"}
        bar.addView(count,LinearLayout.LayoutParams(0,WRAP_CONTENT,1f))
        val mime=intent.type.orEmpty()
        if(mime=="application/pdf"){
            action("上一页"){if(!busy&&page>0){page--;render()}}
            action("下一页"){if(!busy&&page+1<(doc?.pageCount?:0)){page++;render()}}
        }
        layout.addView(bar,MATCH_PARENT,WRAP_CONTENT)
        contentBox=FrameLayout(this)
        image=ImageView(this).apply{scaleType=ImageView.ScaleType.FIT_CENTER}
        loading=TextView(this).apply{text="正在读取文件…";textSize=15f;setTextColor(mutedColor);gravity=Gravity.CENTER}
        contentBox.addView(image,MATCH_PARENT,MATCH_PARENT)
        contentBox.addView(loading,MATCH_PARENT,MATCH_PARENT)
        layout.addView(contentBox,LinearLayout.LayoutParams(MATCH_PARENT,0,1f))
        setContentView(layout)
        val uri=intent.data?:return finish()
        if(uri.scheme!="content")return finish()
        worker.execute{
            try {
                if(mime=="application/pdf"){
                    doc=PdfRenderer(contentResolver.openFileDescriptor(uri,"r")!!)
                    runOnUiThread{if(!isDestroyed){loading.visibility=View.GONE;render()}}
                }else if(mime.startsWith("image/")){
                    val opt=BitmapFactory.Options().apply{inJustDecodeBounds=true}
                    contentResolver.openInputStream(uri)!!.use{BitmapFactory.decodeStream(it,null,opt)}
                    require(opt.outWidth>0 && opt.outHeight>0)
                    while(maxOf(opt.outWidth,opt.outHeight)/opt.inSampleSize.coerceAtLeast(1)>2400)opt.inSampleSize=opt.inSampleSize.coerceAtLeast(1)*2
                    opt.inJustDecodeBounds=false
                    val bmp=contentResolver.openInputStream(uri)!!.use{BitmapFactory.decodeStream(it,null,opt)}
                    require(bmp!=null)
                    runOnUiThread{if(!isDestroyed){loading.visibility=View.GONE;image.setImageBitmap(bmp)}}
                }else{
                    val text=contentResolver.openInputStream(uri)!!.bufferedReader().use{reader->
                        val chars=CharArray(300001)
                        var size=0
                        while(size<chars.size){val n=reader.read(chars,size,chars.size-size);if(n<0)break;size+=n}
                        String(chars,0,size.coerceAtMost(300000))+if(size>300000)"\n… 仅预览前 30 万字符" else ""
                    }
                    runOnUiThread{
                        if(isDestroyed)return@runOnUiThread
                        contentBox.removeView(image)
                        contentBox.removeView(loading)
                        val scroll=ScrollView(this)
                        scroll.setBackgroundColor(surfaceColor)
                        scroll.addView(TextView(this).apply{
                            setTextColor(inkColor);setTextIsSelectable(true);textSize=16f
                            setLineSpacing(0f,1.36f);setPadding(px(18),px(8),px(18),px(24));setText(text)
                        })
                        contentBox.addView(scroll,MATCH_PARENT,MATCH_PARENT)
                    }
                }
            }catch(e:Exception){runOnUiThread{count.text="无法读取文件";loading.text="无法读取文件"}}
        }
    }
    private fun render(){
        if(isDestroyed||worker.isShutdown)return
        busy=true
        worker.execute{
            val bmp=runCatching{doc!!.openPage(page).use{p->
                val scale=2200f/maxOf(p.width,p.height)
                Bitmap.createBitmap((p.width*scale).toInt(),(p.height*scale).toInt(),Bitmap.Config.ARGB_8888).also{
                    it.eraseColor(Color.WHITE);p.render(it,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                }
            }}.getOrNull()
            runOnUiThread{
                busy=false
                count.text=if(bmp==null)"无法显示" else "${page+1} / ${doc?.pageCount}"
                image.setImageBitmap(bmp)
            }
        }
    }
    override fun onSaveInstanceState(b:Bundle){super.onSaveInstanceState(b);b.putInt("page",page)}
    override fun onDestroy(){worker.execute{doc?.close()};worker.shutdown();super.onDestroy()}
}
