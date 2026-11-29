package com.vega

import android.graphics.Color
import android.os.Build
import android.view.ViewTreeObserver
import android.view.Window
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.doOnDetach
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.modal.ReactModalHostView
import java.util.Collections
import java.util.WeakHashMap

class VegaModalSystemBarsPackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION") // This app uses the legacy React Native architecture.
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      listOf(VegaModalSystemBarsModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
      emptyList()
}

private class VegaModalSystemBarsModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
  private val observedWindows = Collections.newSetFromMap(WeakHashMap<Window, Boolean>())

  override fun getName() = "VegaModalSystemBars"

  @ReactMethod
  fun applyToModal(reactTag: Int) {
    UiThreadUtil.runOnUiThread {
      val manager = UIManagerHelper.getUIManagerForReactTag(context, reactTag)
      val host = try {
        manager?.resolveView(reactTag) as? ReactModalHostView
      } catch (_: IllegalViewOperationException) {
        // The dialog can close before the UI thread handles the request.
        null
      }
      val window = host?.dialog?.window ?: return@runOnUiThread

      if (!observedWindows.add(window)) return@runOnUiThread
      val decor = window.decorView
      val insetsController = WindowInsetsControllerCompat(window, decor)
      updateNavigationBar(window, insetsController)

      // React Native reapplies its window properties during updates and on host resume.
      val listener = ViewTreeObserver.OnPreDrawListener {
        updateNavigationBar(window, insetsController)
        true
      }
      val observer = decor.viewTreeObserver
      observer.addOnPreDrawListener(listener)
      decor.doOnDetach {
        val activeObserver = if (observer.isAlive) observer else decor.viewTreeObserver
        activeObserver.removeOnPreDrawListener(listener)
        observedWindows.remove(window)
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun updateNavigationBar(window: Window, insetsController: WindowInsetsControllerCompat) {
    if (window.navigationBarColor != Color.TRANSPARENT) {
      window.navigationBarColor = Color.TRANSPARENT
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && window.isNavigationBarContrastEnforced) {
      window.isNavigationBarContrastEnforced = false
    }
    if (insetsController.isAppearanceLightNavigationBars) {
      insetsController.isAppearanceLightNavigationBars = false
    }
  }
}
