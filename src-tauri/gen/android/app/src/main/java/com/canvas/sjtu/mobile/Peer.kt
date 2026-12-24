package com.canvas.sjtu.mobile

import android.util.Base64
import org.json.JSONObject
import java.net.*
import java.io.*
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import java.util.concurrent.Executors

// A short-lived LAN listener. The AES key stays in the code shown to the user.
internal object Peer {
    private val pool = Executors.newCachedThreadPool()
    private val rng = SecureRandom()
    private const val LIMIT = 20*1024*1024
    @Volatile private var active:ServerSocket?=null
    @Synchronized fun close(){active?.close();active=null}
    private fun crypt(mode:Int,key:ByteArray,iv:ByteArray,input:ByteArray):ByteArray =
        Cipher.getInstance("AES/GCM/NoPadding").run {
            init(mode,SecretKeySpec(key,"AES"),GCMParameterSpec(128,iv))
            updateAAD("YanSi-1".toByteArray())
            doFinal(input)
        }
    @Synchronized fun share(payload:String):JSONObject {
        close()
        val address=NetworkInterface.getNetworkInterfaces().toList()
            .filter{it.isUp && !it.isLoopback && !it.isPointToPoint}
            .sortedByDescending{it.name.startsWith("wlan") || it.name.startsWith("ap")}
            .flatMap{it.inetAddresses.toList()}.firstOrNull{it is Inet4Address && it.isSiteLocalAddress}
            ?: error("请连接同一 Wi-Fi 或手机热点")
        val key=ByteArray(32).also(rng::nextBytes)
        val iv=ByteArray(12).also(rng::nextBytes)
        val bytes=crypt(Cipher.ENCRYPT_MODE,key,iv,payload.toByteArray())
        require(bytes.size<=LIMIT){"本次内容超过 20 MB，请分批选择"}
        val socket=ServerSocket(0,1,address)
        active=socket
        socket.soTimeout=120000
        pool.execute{
            runCatching { socket.use { server ->
                server.accept().use { client ->
                    client.soTimeout=10000
                    val out=DataOutputStream(client.getOutputStream())
                    out.write(iv);out.writeInt(bytes.size);out.write(bytes);out.flush()
                }
            }}
        }
        pool.execute{Thread.sleep(120000);socket.close()}
        return JSONObject().put("code","YS1:${address.hostAddress}:${socket.localPort}:"+Base64.encodeToString(key,11))
    }
    fun receive(code:String):JSONObject {
        val parts=code.trim().split(':')
        require(parts.size==4 && parts[0]=="YS1" && parts[1].matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))){"无效传输码"}
        val ip=InetAddress.getByName(parts[1])
        val port=parts[2].toInt()
        val key=Base64.decode(parts[3],11)
        require(ip.isSiteLocalAddress && port in 1024..65535 && key.size==32)
        return Socket().use { socket ->
            socket.connect(InetSocketAddress(ip,port),5000)
            socket.soTimeout=15000
            val input=DataInputStream(socket.getInputStream())
            val iv=ByteArray(12).also{input.readFully(it)}
            val size=input.readInt()
            require(size in 16..LIMIT)
            val body=ByteArray(size).also{input.readFully(it)}
            JSONObject().put("payload",String(crypt(Cipher.DECRYPT_MODE,key,iv,body),Charsets.UTF_8))
        }
    }
}
