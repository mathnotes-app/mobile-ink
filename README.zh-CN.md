# @mathnotes/mobile-ink

[English](README.md) | 简体中文

从 MathNotes 画布抽离开源的生产级 React Native 原生手写与连续笔记引擎。

<p>
  <a href="https://www.npmjs.com/package/@mathnotes/mobile-ink"><img src="https://img.shields.io/npm/v/@mathnotes/mobile-ink.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/@mathnotes/mobile-ink"><img src="https://img.shields.io/npm/dm/@mathnotes/mobile-ink.svg" alt="npm downloads" /></a>
  <a href="https://github.com/mathnotes-app/mobile-ink/actions/workflows/ci.yml"><img src="https://github.com/mathnotes-app/mobile-ink/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="https://github.com/mathnotes-app/mobile-ink/releases/latest"><img src="https://img.shields.io/github/v/release/mathnotes-app/mobile-ink" alt="GitHub release" /></a>
  <a href="https://github.com/mathnotes-app/mobile-ink/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@mathnotes/mobile-ink.svg" alt="license" /></a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/mobile-ink-cover.jpg" alt="使用 Mobile Ink 示例画布绘制的封面" width="680" />
</p>

`@mathnotes/mobile-ink` 是一个 iOS 优先的 React Native 原生绘图引擎，提供 Apple Pencil 低延迟输入、C++ Skia/Metal 原生渲染、笔迹序列化、套索选区编辑、双指缩放、惯性滚动以及基于固定原生引擎池的连续多页笔记本画布。

完整生产级开源参考应用：[OpenNotes](https://github.com/mathnotes-app/OpenNotes)（[App Store](https://apps.apple.com/app/id6771224004)）。

## 效果演示

| 书写与工具 | 套索选区编辑 | 长文档连续交互 |
| --- | --- | --- |
| ![Drawing with Mobile Ink](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/mobile-ink-sketch.gif) | ![Selection editing](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/selection-editing-demo.gif) | ![Large notebook interaction](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/large-notebook-performance.gif) |

完整视频：
[书写、工具与图形识别](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/tools-and-shapes-demo.mp4)、
[套索选区编辑](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/selection-editing-demo.mp4)、
[大笔记本性能演示](https://raw.githubusercontent.com/mathnotes-app/mobile-ink/main/docs/assets/large-notebook-performance.mp4)。

## 为什么构建这个引擎？

在 React Native 生态中，一直缺少能够支撑真正笔记应用的开源手写画布方案。单个画布远远不够——一款可用的笔记应用需要同时解决长文档分页、跨页书写、Apple Pencil 延迟、高倍缩放清晰度、套索选区、图形识别、序列化、缩略图预览以及原生内存压力，同时不能让 JS 线程卡死。

MathNotes 从 2025 年 5 月起持续打磨这套引擎，并在经历四次架构重写后将其开源，希望让需要高质量移动端手写画布的团队不必从零重造这套复杂的原生底层。

- 生产应用：[MathNotes](https://apps.apple.com/us/app/mathnotes-ai-notes-for-stem/id6751956086) 与开源应用 [OpenNotes](https://github.com/mathnotes-app/OpenNotes)
- 工程复盘：[Four Engines in Nine Months](https://medium.com/@markmiller0470/four-engines-in-nine-months-what-it-actually-takes-to-build-a-performant-notebook-app-8cc3f6cf9bfc)（记录前三次失败方案及最终原生方案的设计取舍）

## 能力概览

| 领域 | 当前支持 |
| --- | --- |
| iOS Apple Pencil 书写 | 已在生产环境稳定使用 |
| 原生渲染 | 基于共享 C++ Skia 引擎的自定义 iOS `MTKView` 与 Android `TextureView`，支持缩放后高清缓存渲染 |
| 连续多页笔记本 | 固定大小的原生引擎池，支持惯性滚动与双指缩放 |
| 绘图工具 | 钢笔、荧光笔、蜡笔、书法笔、橡皮擦、套索选择与图形识别 |
| 序列化 | JSON 笔迹数据格式以及原生页面加载/保存/导出辅助接口 |
| 示例应用 | Expo dev-client 示例工程，演示连续画布、工具栏、选区、缩放与本地存取 |
| Android 支持 | V1 原生绘图支持（GPU Ganesh 渲染、引擎池分页、缩略图、橡皮擦、选区与 PDF 底图） |
| Expo Go | 不支持（包含原生 C++/Metal/Kotlin 代码，需使用 dev-client 或 prebuild） |

## 安装

```sh
npm install @mathnotes/mobile-ink \
  @shopify/react-native-skia \
  react-native-gesture-handler \
  react-native-reanimated \
  react-native-worklets
cd ios && pod install
```

如使用 Expo，请配合 dev-client 或 prebuild 使用（不支持 Expo Go）。Android 构建需要已配置好 Android SDK、NDK 与 CMake 工具链。

## 快速开始

```tsx
import React, { useRef, useState } from 'react';
import { SafeAreaView } from 'react-native';
import {
  InfiniteInkCanvas,
  type ContinuousEnginePoolToolState,
  type InfiniteInkCanvasRef,
} from '@mathnotes/mobile-ink';

export function Notebook() {
  const canvasRef = useRef<InfiniteInkCanvasRef | null>(null);
  const [toolState, setToolState] = useState<ContinuousEnginePoolToolState>({
    toolType: 'pen',
    width: 3,
    color: '#111111',
    eraserMode: 'pixel',
  });

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <InfiniteInkCanvas
        ref={canvasRef}
        style={{ flex: 1 }}
        toolState={toolState}
        backgroundType="plain"
        fingerDrawingEnabled={false}
        onDrawingChange={() => {
          // 在此接入你的本地保存或防抖持久化逻辑
        }}
      />
    </SafeAreaView>
  );
}
```

## 文档

- [英文完整 README](README.md)
- [架构说明](docs/architecture.md)
- [API 参考](docs/api.md)
- [发布流程](docs/releasing.md)
- [更新日志](CHANGELOG.md)

## 开源协议

Apache-2.0. Copyright BuilderPro LLC.
