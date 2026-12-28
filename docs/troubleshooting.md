# iOS and Expo troubleshooting

## The native view or module is missing

Expo Go cannot load Mobile Ink's native iOS code. Use a development build. From the repository root, after installing the example's dependencies, run these commands.

```sh
cd example
npx expo prebuild --platform ios
cd ios
pod install
cd ..
npx expo run:ios
```

If your React Native app already has an `ios` directory, run `pod install` there and rebuild the app. Rebuild and reinstall after changing native code. Reloading JavaScript alone leaves the previous native code on the device.

## The app still runs an old build

In Xcode, open Settings → Locations and follow the arrow next to Derived Data. Close the project and clear only its own build folder there. Reopen the workspace and rebuild.

## Metro shows stale JavaScript or a worklet fails to load

Check the Babel configuration first. The [example](../example/babel.config.js) uses Reanimated 4 with `react-native-worklets/plugin` last in the plugins list.

Stop Metro. From the `example` directory, run `npx expo start --dev-client --clear` and reconnect the development build. If you changed native dependencies, repeat the pod install and rebuild steps above.
