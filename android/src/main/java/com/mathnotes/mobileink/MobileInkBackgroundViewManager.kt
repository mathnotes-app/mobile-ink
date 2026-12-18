package com.mathnotes.mobileink

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

/** Android counterpart of the iOS MobileInkBackgroundView manager. */
class MobileInkBackgroundViewManager : SimpleViewManager<MobileInkBackgroundView>() {
    override fun getName() = NAME

    override fun createViewInstance(reactContext: ThemedReactContext) = MobileInkBackgroundView(reactContext)

    @ReactProp(name = "backgroundType")
    fun setBackgroundType(view: MobileInkBackgroundView, type: String?) {
        view.backgroundType = type ?: "plain"
    }

    @ReactProp(name = "pdfBackgroundUri")
    fun setPdfBackgroundUri(view: MobileInkBackgroundView, uri: String?) {
        view.pdfBackgroundUri = uri
    }

    @ReactProp(name = "displayAppearance")
    fun setDisplayAppearance(view: MobileInkBackgroundView, appearance: String?) {
        view.displayAppearance = appearance ?: "light"
    }

    companion object {
        const val NAME = "MobileInkBackgroundView"
    }
}
