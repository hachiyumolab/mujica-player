package com.hachiyumolab.mujica

import android.content.Context
import androidx.annotation.StyleRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.core.content.res.use

// スキンとライト・ダークは別に保存する。OS に追従しても配色は保つ。
internal enum class MujicaSkin(
    val preferenceKey: String,
    val label: String,
    @StyleRes val lightStyle: Int,
    @StyleRes val darkStyle: Int,
) {
    STANDARD("standard", "標準", R.style.MujicaSkinStandardLight, R.style.MujicaSkinStandardDark),
    NEBULA("nebula", "Nebula", R.style.MujicaSkinNebulaLight, R.style.MujicaSkinNebulaDark),
    LATTE("latte", "ラテ", R.style.MujicaSkinLatteLight, R.style.MujicaSkinLatteDark),
    TERMINAL("terminal", "Terminal", R.style.MujicaSkinTerminalLight, R.style.MujicaSkinTerminalDark),
    OCEAN("ocean", "オーシャン", R.style.MujicaSkinOceanLight, R.style.MujicaSkinOceanDark),
    FOREST("forest", "フォレスト", R.style.MujicaSkinForestLight, R.style.MujicaSkinForestDark),
    PRINCESS("princess", "プリンセス", R.style.MujicaSkinPrincessLight, R.style.MujicaSkinPrincessDark);

    companion object {
        fun fromPreference(value: String?) = entries.firstOrNull { it.preferenceKey == value } ?: STANDARD
    }
}

internal data class MujicaEffectsColors(val primary: Color, val secondary: Color, val accent: Color)
internal val LocalSkinEffects = staticCompositionLocalOf {
    MujicaEffectsColors(Color.Unspecified, Color.Unspecified, Color.Unspecified)
}
// いいね・イマイチ・お気に入りの印と、スター（1〜5）の色。
internal data class MarkColors(val like: Color, val dislike: Color, val star: Color, val rating: Color) {
    fun of(kind: TrackMark): Color = when (kind) {
        TrackMark.FAVORITE -> like
        TrackMark.DISLIKE -> dislike
        TrackMark.STAR -> star
    }
}
internal val LocalMarkColors = staticCompositionLocalOf { MarkColors(Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified) }
internal val LocalSkinDark = staticCompositionLocalOf { false }
private val LocalSkin = staticCompositionLocalOf { MujicaSkin.STANDARD }
private val LocalSkinSignature = staticCompositionLocalOf { Pair(Color.Transparent, Color.Transparent) }

private data class SkinTokens(
    val background: Color,
    val surface: Color,
    val raised: Color,
    val field: Color,
    val border: Color,
    val controlBorder: Color,
    val text: Color,
    val muted: Color,
    val accent: Color,
    val accentText: Color,
    val danger: Color,
    val effects: MujicaEffectsColors,
    val signature: Pair<Color, Color>,
)

private fun loadSkin(context: Context, skin: MujicaSkin, dark: Boolean): SkinTokens {
    val style = if (dark) skin.darkStyle else skin.lightStyle
    return context.obtainStyledAttributes(style, R.styleable.MujicaSkinTokens).use { tokens ->
        fun color(index: Int) = Color(tokens.getColor(index, 0))
        SkinTokens(
            background = color(R.styleable.MujicaSkinTokens_skinBackground),
            surface = color(R.styleable.MujicaSkinTokens_skinSurface),
            raised = color(R.styleable.MujicaSkinTokens_skinSurfaceRaised),
            field = color(R.styleable.MujicaSkinTokens_skinField),
            border = color(R.styleable.MujicaSkinTokens_skinBorder),
            controlBorder = color(R.styleable.MujicaSkinTokens_skinControlBorder),
            text = color(R.styleable.MujicaSkinTokens_skinText),
            muted = color(R.styleable.MujicaSkinTokens_skinTextMuted),
            accent = color(R.styleable.MujicaSkinTokens_skinAccent),
            accentText = color(R.styleable.MujicaSkinTokens_skinAccentText),
            danger = color(R.styleable.MujicaSkinTokens_skinDanger),
            effects = MujicaEffectsColors(
                color(R.styleable.MujicaSkinTokens_skinEffectPrimary),
                color(R.styleable.MujicaSkinTokens_skinEffectSecondary),
                color(R.styleable.MujicaSkinTokens_skinEffectAccent),
            ),
            signature = color(R.styleable.MujicaSkinTokens_skinSignature) to
                color(R.styleable.MujicaSkinTokens_skinSignatureAlternate),
        )
    }
}

// inverseAccent は、明暗が逆になるお知らせの帯で使う、反対の配色の強調色
private fun SkinTokens.colorScheme(dark: Boolean, inverseAccent: Color): ColorScheme {
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val accentSoft = lerp(surface, accent, if (dark) 0.22f else 0.12f)
    return base.copy(
        primary = accent,
        onPrimary = accentText,
        primaryContainer = accentSoft,
        onPrimaryContainer = text,
        inversePrimary = lerp(inverseAccent, background, 0.15f), // どのスキンでも、帯の上でコントラスト比 4.5 以上
        secondary = accent,
        onSecondary = accentText,
        secondaryContainer = accentSoft,
        onSecondaryContainer = text,
        tertiary = accent,
        onTertiary = accentText,
        tertiaryContainer = field,
        onTertiaryContainer = text,
        background = background,
        onBackground = text,
        surface = background,
        onSurface = text,
        surfaceVariant = field,
        onSurfaceVariant = muted,
        surfaceTint = accent,
        inverseSurface = text,
        inverseOnSurface = background,
        error = danger,
        onError = accentText,
        errorContainer = lerp(surface, danger, 0.16f),
        onErrorContainer = text,
        outline = controlBorder,
        outlineVariant = border,
        surfaceBright = raised,
        surfaceDim = surface,
        surfaceContainerLowest = background,
        surfaceContainerLow = surface,
        surfaceContainer = raised,
        surfaceContainerHigh = field,
        surfaceContainerHighest = field,
    )
}

private val standardShapes = Shapes()
private val terminalShapes = Shapes(
    extraSmall = RoundedCornerShape(2.dp),
    small = RoundedCornerShape(3.dp),
    medium = RoundedCornerShape(4.dp),
    large = RoundedCornerShape(6.dp),
    extraLarge = RoundedCornerShape(6.dp),
)
private val latteShapes = Shapes(
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(20.dp),
)
private val roundShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(28.dp),
)
private val standardTypography = Typography()
private val terminalTypography = with(standardTypography) {
    copy(
        displayLarge = displayLarge.copy(fontFamily = FontFamily.Monospace),
        displayMedium = displayMedium.copy(fontFamily = FontFamily.Monospace),
        displaySmall = displaySmall.copy(fontFamily = FontFamily.Monospace),
        headlineLarge = headlineLarge.copy(fontFamily = FontFamily.Monospace),
        headlineMedium = headlineMedium.copy(fontFamily = FontFamily.Monospace),
        headlineSmall = headlineSmall.copy(fontFamily = FontFamily.Monospace),
        titleLarge = titleLarge.copy(fontFamily = FontFamily.Monospace),
        titleMedium = titleMedium.copy(fontFamily = FontFamily.Monospace),
        titleSmall = titleSmall.copy(fontFamily = FontFamily.Monospace),
        bodyLarge = bodyLarge.copy(fontFamily = FontFamily.Monospace),
        bodyMedium = bodyMedium.copy(fontFamily = FontFamily.Monospace),
        bodySmall = bodySmall.copy(fontFamily = FontFamily.Monospace),
        labelLarge = labelLarge.copy(fontFamily = FontFamily.Monospace),
        labelMedium = labelMedium.copy(fontFamily = FontFamily.Monospace),
        labelSmall = labelSmall.copy(fontFamily = FontFamily.Monospace),
    )
}

@Composable
internal fun MujicaTheme(skin: MujicaSkin, dark: Boolean, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val tokens = remember(context, skin, dark) { loadSkin(context, skin, dark) }
    val colors = remember(tokens, dark) { tokens.colorScheme(dark, loadSkin(context, skin, !dark).accent) }
    val shapes = when (skin) {
        MujicaSkin.LATTE -> latteShapes
        MujicaSkin.TERMINAL -> terminalShapes
        MujicaSkin.FOREST, MujicaSkin.PRINCESS -> roundShapes
        else -> standardShapes
    }
    val typography = if (skin == MujicaSkin.TERMINAL) terminalTypography else standardTypography
    val marks = MarkColors(
        like = tokens.accent,
        dislike = tokens.danger,
        star = colorResource(R.color.mark_like),
        rating = colorResource(if (dark) R.color.mark_star_dark else R.color.mark_star_light),
    )
    CompositionLocalProvider(
        LocalMarkColors provides marks,
        LocalSkinEffects provides tokens.effects,
        LocalSkinDark provides dark,
        LocalSkin provides skin,
        LocalSkinSignature provides tokens.signature,
    ) {
        MaterialTheme(colorScheme = colors, shapes = shapes, typography = typography, content = content)
    }
}

// 照明条件を変えずに、設定から各スキンのアクセントを見て選ぶ。
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SkinOptions(skin: MujicaSkin, onSkinChange: (MujicaSkin) -> Unit) {
    val context = LocalContext.current
    val dark = LocalSkinDark.current
    // 全部の選択肢が見えるように、入らない分は次の行に送る
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        MujicaSkin.entries.forEach { choice ->
            val preview = remember(context, choice, dark) { loadSkin(context, choice, dark) }
            FilterChip(
                selected = skin == choice,
                onClick = { onSkinChange(choice) },
                label = { Text(choice.label) },
                leadingIcon = { Box(Modifier.size(12.dp).background(preview.accent, CircleShape)) },
            )
        }
    }
}

// PWA のスキン固有の色とモチーフを、画面の下地に静かに描く。
@Composable
internal fun SkinBackdrop(modifier: Modifier = Modifier, animated: Boolean = false) {
    val skin = LocalSkin.current
    val dark = LocalSkinDark.current
    val colors = LocalSkinEffects.current
    val (signature, alternate) = LocalSkinSignature.current
    if (skin == MujicaSkin.STANDARD || (animated && (skin == MujicaSkin.NEBULA || skin == MujicaSkin.OCEAN))) return
    Canvas(modifier) {
        if (size.isEmpty()) return@Canvas
        when (skin) {
            MujicaSkin.STANDARD -> Unit
            MujicaSkin.LATTE -> drawRect(
                brush = Brush.verticalGradient(
                    listOf(signature.copy(alpha = 0.16f), Color.Transparent),
                    endY = 150.dp.toPx(),
                ),
            )
            MujicaSkin.TERMINAL -> if (!dark) {
                val spacing = 22.dp.toPx()
                var y = spacing / 2f
                while (y < size.height) {
                    drawCircle(signature, 3.dp.toPx(), Offset(7.dp.toPx(), y))
                    y += spacing
                }
            }
            MujicaSkin.OCEAN -> if (!dark) {
                drawRect(
                    Brush.linearGradient(
                        listOf(Color.Transparent, alternate.copy(alpha = 0.7f)),
                        start = Offset(size.width * 0.3f, size.height * 0.2f),
                        end = Offset(size.width, size.height),
                    ),
                )
                drawRect(
                    Brush.radialGradient(
                        listOf(signature, Color.Transparent),
                        center = Offset(size.width * 0.92f, size.height * 0.03f),
                        radius = size.width * 0.85f,
                    ),
                )
            }
            MujicaSkin.FOREST -> {
                drawRect(
                    Brush.radialGradient(
                        listOf(signature.copy(alpha = 0.15f), Color.Transparent),
                        center = Offset(size.width * 0.88f, 0f),
                        radius = size.width * 0.8f,
                    ),
                )
                drawRect(
                    Brush.radialGradient(
                        listOf(signature.copy(alpha = 0.07f), Color.Transparent),
                        center = Offset(size.width * 0.58f, size.height * 0.1f),
                        radius = size.width * 0.56f,
                    ),
                )
            }
            MujicaSkin.PRINCESS -> {
                drawRect(
                    Brush.radialGradient(
                        listOf(signature.copy(alpha = 0.16f), Color.Transparent),
                        center = Offset(size.width * 0.92f, 0f),
                        radius = size.width * 0.9f,
                    ),
                )
                // PWA の地に敷くハートの柄（120dp の区画に 4 つ）と同じ並び
                val tile = 120.dp.toPx()
                for (row in 0..(size.height / tile).toInt()) {
                    for (column in 0..(size.width / tile).toInt()) {
                        princessHearts.forEach { (x, y, scale) ->
                            translate((column + x) * tile, (row + y) * tile) {
                                drawPath(heartPath(11.dp.toPx() * scale), signature.copy(alpha = if (dark) 0.08f else 0.11f))
                            }
                        }
                    }
                }
            }
            MujicaSkin.NEBULA -> {
                drawRect(
                    Brush.radialGradient(
                        listOf(colors.secondary.copy(alpha = 0.24f), Color.Transparent),
                        center = Offset(size.width * 0.9f, size.height * 0.06f),
                        radius = size.width,
                    ),
                )
                drawRect(
                    Brush.radialGradient(
                        listOf(colors.accent.copy(alpha = 0.17f), Color.Transparent),
                        center = Offset(size.width * 0.07f, size.height * 0.93f),
                        radius = size.width * 0.95f,
                    ),
                )
                val tile = 320.dp.toPx()
                val opacity = if (dark) 0.55f else 0.45f
                for (row in 0 until (size.height / tile).toInt() + 1) {
                    for (column in 0 until (size.width / tile).toInt() + 1) {
                        nebulaStars.forEachIndexed { i, star ->
                            drawCircle(
                                signature.copy(alpha = opacity),
                                (if (i % 3 == 0) 1.5.dp else 1.dp).toPx(),
                                Offset((column + star.x) * tile, (row + star.y) * tile),
                            )
                        }
                    }
                }
            }
        }
    }
}

private val princessHearts = listOf(
    Triple(0.25f, 0.27f, 1f), Triple(0.75f, 0.73f, 0.7f), Triple(0.73f, 0.22f, 0.36f), Triple(0.28f, 0.77f, 0.42f),
)

// ハートの形（原点が中心。大きさ size）
private fun heartPath(size: Float) = Path().apply {
    moveTo(0f, size * 0.95f)
    cubicTo(-size * 1.5f, -size * 0.1f, -size * 0.8f, -size * 1.25f, 0f, -size * 0.45f)
    cubicTo(size * 0.8f, -size * 1.25f, size * 1.5f, -size * 0.1f, 0f, size * 0.95f)
    close()
}

private val nebulaStars = listOf(
    Offset(0.12f, 0.18f), Offset(0.27f, 0.64f), Offset(0.43f, 0.32f), Offset(0.58f, 0.82f),
    Offset(0.71f, 0.22f), Offset(0.86f, 0.58f), Offset(0.93f, 0.08f), Offset(0.35f, 0.92f),
)
