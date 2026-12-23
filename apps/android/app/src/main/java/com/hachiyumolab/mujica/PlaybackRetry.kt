package com.hachiyumolab.mujica

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import kotlinx.coroutines.flow.MutableStateFlow

// 通信が切れても再生を止めず、読み込み中のまま試し続ける。つながれば、途切れた位置から鳴る。
// エラーで止めてしまうと、通知と前面サービスが外れ、画面を消している間は Android に再開を断られる。
// 間隔は最長 5 秒。60 回（5〜13 分）続けて失敗したら、エラーとして止める。
@OptIn(UnstableApi::class)
internal object PlaybackRetry : DefaultLoadErrorHandlingPolicy(60) {
    /** 音が途切れていて、読み込みに失敗している間だけ true */
    val reconnecting = MutableStateFlow(false)

    override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
        val error = info.exception
        val status = (error as? HttpDataSource.InvalidResponseCodeException)?.responseCode
        return if (waits(error is HttpDataSource.HttpDataSourceException, status, info.errorCount)) super.getRetryDelayMsFor(info)
        else C.TIME_UNSET
    }

    // 待てば直る失敗か。サーバーに曲が無いなど、待っても直らないものは 3 回で打ち切る
    internal fun waits(network: Boolean, status: Int?, failures: Int): Boolean =
        failures <= DEFAULT_MIN_LOADABLE_RETRY_COUNT || network && (status == null || status >= 500)
}
