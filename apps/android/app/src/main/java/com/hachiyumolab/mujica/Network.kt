package com.hachiyumolab.mujica

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

// 端末が圏外（機内モードなど）か。VPN だけが残っていても通信はできないので、VPN 以外の回線で判断する
internal object NetworkStatus {
    private val state = MutableStateFlow(false)
    val offline: StateFlow<Boolean> = state
    private var watching = false

    // 画面と再生サービスの、先に始まったほうが呼ぶ。アプリが動いている間は見続ける
    fun watch(context: Context) {
        if (watching) return
        watching = true
        val manager = context.applicationContext.getSystemService(ConnectivityManager::class.java)
        val lines = HashSet<Network>()
        fun usable(network: Network) =
            manager.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) == true
        @Suppress("DEPRECATION")
        state.value = manager.allNetworks.none(::usable)
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            .build()
        manager.registerNetworkCallback(request, object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = synchronized(lines) {
                lines += network
                state.value = false
            }

            override fun onLost(network: Network) = synchronized(lines) {
                lines -= network
                state.value = lines.isEmpty()
            }
        })
    }
}
