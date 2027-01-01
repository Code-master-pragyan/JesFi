# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Keep attributes required for reflection, generics, and WebView JS interfaces
-keepattributes Signature,InnerClasses,EnclosingMethod,JavascriptInterface,*Annotation*

# React Native & Hermes
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-dontwarn com.facebook.react.**

# Expo Modules
-keep class expo.modules.** { *; }
-keepclassmembers class * {
    @expo.modules.kotlin.modules.Module *;
}

# Razorpay SDK (reflection & WebView JavascriptInterface callbacks)
-keep class com.razorpay.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-dontwarn com.razorpay.**

# Google Maps, react-native-maps & Firebase (FCM)
-keep class com.rnmaps.** { *; }
-keep class com.google.android.gms.** { *; }
-keep class com.google.firebase.** { *; }
-dontwarn com.google.android.gms.**
-dontwarn com.google.firebase.**

# Networking (OkHttp / Okio)
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
