#import <React/RCTViewManager.h>
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(MobileInkCanvasViewManager, RCTViewManager)

RCT_EXPORT_VIEW_PROPERTY(onDrawingChange, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onDrawingBegin, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onInkSelectionChange, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onPencilDoubleTap, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onImageLayersError, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onImageLayersReady, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onZoomPreparationReady, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(zoomPreparationTarget, NSString)
RCT_EXPORT_VIEW_PROPERTY(documentImageLayersJSON, NSString)
RCT_EXPORT_VIEW_PROPERTY(backgroundType, NSString)
RCT_EXPORT_VIEW_PROPERTY(displayAppearance, NSString)
RCT_EXPORT_VIEW_PROPERTY(pdfBackgroundUri, NSString)
RCT_EXPORT_VIEW_PROPERTY(renderSuspended, BOOL)
RCT_EXPORT_VIEW_PROPERTY(renderBackend, NSString)
RCT_EXPORT_VIEW_PROPERTY(drawingPolicy, NSString)
RCT_EXPORT_VIEW_PROPERTY(holdToShapeEnabled, BOOL)
RCT_EXPORT_VIEW_PROPERTY(selectionToolbarHidden, BOOL)
RCT_EXPORT_VIEW_PROPERTY(multiFingerTapsEnabled, BOOL)
RCT_EXPORT_VIEW_PROPERTY(smoothingLevel, NSString)
RCT_EXPORT_VIEW_PROPERTY(selectionConfinement, NSString)
RCT_EXPORT_VIEW_PROPERTY(selectionConfinementPageCount, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(selectionConfinementPage, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(viewportMotionActive, BOOL)
RCT_EXPORT_VIEW_PROPERTY(continuousDocument, BOOL)
RCT_EXPORT_VIEW_PROPERTY(renderScale, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(renderViewportLeftRatio, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(renderViewportTopRatio, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(renderViewportWidthRatio, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(renderViewportHeightRatio, CGFloat)

RCT_EXTERN_METHOD(clear:(nonnull NSNumber *)node)
RCT_EXTERN_METHOD(clearDocumentPage:(nonnull NSNumber *)node pageIndex:(nonnull NSNumber *)pageIndex pageHeight:(nonnull NSNumber *)pageHeight)
RCT_EXTERN_METHOD(recordExternalEdit:(nonnull NSNumber *)node before:(NSString *)before after:(NSString *)after callback:(RCTResponseSenderBlock)callback)
RCT_EXTERN_METHOD(getHistoryState:(nonnull NSNumber *)node callback:(RCTResponseSenderBlock)callback)
RCT_EXTERN_METHOD(reserveLayerOrder:(nonnull NSNumber *)node callback:(RCTResponseSenderBlock)callback)
RCT_EXTERN_METHOD(undo:(nonnull NSNumber *)node)
RCT_EXTERN_METHOD(redo:(nonnull NSNumber *)node)

RCT_EXTERN_METHOD(setTool:(nonnull NSNumber *)node
                  toolType:(NSString *)toolType
                  width:(CGFloat)width
                  color:(NSString *)color
                  eraserMode:(NSString *)eraserMode)

RCT_EXTERN_METHOD(getBase64Data:(nonnull NSNumber *)node
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(loadBase64Data:(nonnull NSNumber *)node
                  base64String:(NSString *)base64String
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(getBase64PngData:(nonnull NSNumber *)node
                  scale:(CGFloat)scale
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(getBase64JpegData:(nonnull NSNumber *)node
                  scale:(CGFloat)scale
                  compression:(CGFloat)compression
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(performCopy:(nonnull NSNumber *)node)
RCT_EXTERN_METHOD(performPaste:(nonnull NSNumber *)node)
RCT_EXTERN_METHOD(performDelete:(nonnull NSNumber *)node)
RCT_EXTERN_METHOD(getSelectionImage:(nonnull NSNumber *)node
                  outputScale:(CGFloat)outputScale
                  padding:(CGFloat)padding
                  background:(NSString *)background
                  callback:(RCTResponseSenderBlock)callback)
RCT_EXTERN_METHOD(simulatePencilDoubleTap:(nonnull NSNumber *)node
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(runBenchmark:(nonnull NSNumber *)node
                  options:(NSDictionary *)options
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(startBenchmarkRecording:(nonnull NSNumber *)node
                  options:(NSDictionary *)options
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(stopBenchmarkRecording:(nonnull NSNumber *)node
                  callback:(RCTResponseSenderBlock)callback)

RCT_EXTERN_METHOD(releaseEngine:(nonnull NSNumber *)node
                  callback:(RCTResponseSenderBlock)callback)

@end
